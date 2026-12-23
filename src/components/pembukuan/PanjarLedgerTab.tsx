import { useMemo, useState } from 'react';
import { Check, FileSpreadsheet, Plus, Printer, X } from 'lucide-react';
import {
  computeAdvanceRemaining,
  computeLedgerWithFilters,
} from '../../lib/bookkeepingEngine.ts';
import { exportReportToExcel, printReportToPdf } from '../../lib/bookkeepingExport.ts';
import { formatRupiah } from '../../lib/format.ts';
import {
  giveAndPostAdvance,
  submitAdvanceAccountability,
  verifyAndPostAdvanceSettlement,
} from '../../services/bookkeepingService.ts';
import type {
  AdvanceAccountability,
  AdvanceRecord,
  BankAccount,
  BookkeepingEntry,
  BudgetAccount,
  CashAccount,
  FiscalYear,
  FundingSource,
  Profile,
  SubActivityItem,
} from '../../types/smartbpp.ts';

interface PanjarLedgerTabProps {
  profile: Profile;
  previewMode: boolean;
  fiscalYears: FiscalYear[];
  selectedFiscalYearId: string;
  fundingSources: FundingSource[];
  subActivities: SubActivityItem[];
  budgetAccounts: BudgetAccount[];
  profiles: Profile[];
  bankAccounts: BankAccount[];
  cashAccounts: CashAccount[];
  advanceRecords: AdvanceRecord[];
  advanceAccountabilities: AdvanceAccountability[];
  entries: BookkeepingEntry[];
  onDataChanged: () => Promise<void>;
}

const ADVANCE_STATUS_LABELS: Record<string, string> = {
  BELUM_DIPERTANGGUNGJAWABKAN: 'Belum Dipertanggungjawabkan',
  DALAM_PROSES: 'Dalam Proses',
  SEBAGIAN_DIPERTANGGUNGJAWABKAN: 'Sebagian Dipertanggungjawabkan',
  SUDAH_DIPERTANGGUNGJAWABKAN: 'Sudah Dipertanggungjawabkan (Lunas)',
  ADA_SISA_DIKEMBALIKAN: 'Ada Sisa Dikembalikan / Berproses',
  BATAL: 'Batal',
};

export function PanjarLedgerTab({
  profile,
  previewMode,
  fiscalYears,
  selectedFiscalYearId,
  fundingSources,
  subActivities,
  budgetAccounts,
  profiles,
  bankAccounts,
  cashAccounts,
  advanceRecords,
  advanceAccountabilities,
  entries,
  onDataChanged,
}: PanjarLedgerTabProps) {
  const isBpp = profile.role === 'BPP';
  const [viewMode, setViewMode] = useState<'register' | 'ledger'>('register');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [showGiveModal, setShowGiveModal] = useState(false);
  const [settleTarget, setSettleTarget] = useState<AdvanceRecord | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const pptkProfiles = useMemo(
    () => profiles.filter((p) => p.is_active && (p.role === 'PPTK' || p.role === 'BPP')),
    [profiles],
  );
  const subMap = useMemo(() => new Map(subActivities.map((s) => [s.id, s])), [subActivities]);
  const profMap = useMemo(() => new Map(profiles.map((p) => [p.id, p])), [profiles]);

  const activeYear =
    fiscalYears.find((f) => f.id === selectedFiscalYearId)?.year ?? new Date().getFullYear();

  const [giveForm, setGiveForm] = useState({
    fundingSourceId: fundingSources[0]?.id ?? '',
    subActivityId: subActivities[0]?.id ?? '',
    accountId: budgetAccounts[0]?.id ?? '',
    pptkId: pptkProfiles[0]?.id ?? '',
    givenDate: new Date().toISOString().slice(0, 10),
    proofNumber: '',
    purpose: '',
    paymentMethod: 'Kas Tunai' as 'Kas Tunai' | 'Transfer Bank',
    bankAccountId: bankAccounts[0]?.id ?? '',
    cashAccountId: cashAccounts[0]?.id ?? '',
    amount: 0,
    notes: '',
  });

  const [settleForm, setSettleForm] = useState({
    entryKind: 'PERTANGGUNGJAWABAN' as
      | 'PERTANGGUNGJAWABAN'
      | 'PENGEMBALIAN_SISA'
      | 'TAMBAHAN_PEMBAYARAN',
    recordDate: new Date().toISOString().slice(0, 10),
    proofNumber: '',
    subActivityId: '',
    accountId: '',
    paymentMethod: 'Kas Tunai' as 'Kas Tunai' | 'Transfer Bank',
    amount: 0,
    description: '',
  });

  const scopedAdvances = useMemo(
    () =>
      advanceRecords.filter((a) => {
        if (a.fiscal_year_id !== selectedFiscalYearId) return false;
        if (!isBpp && a.pptk_id !== profile.id) return false;
        if (statusFilter !== 'all' && a.status !== statusFilter) return false;
        return true;
      }),
    [advanceRecords, selectedFiscalYearId, isBpp, profile.id, statusFilter],
  );

  const ledger = useMemo(
    () =>
      computeLedgerWithFilters({
        allEntries: entries,
        bookType: 'PANJAR',
        fiscalYearId: selectedFiscalYearId,
      }),
    [entries, selectedFiscalYearId],
  );

  const pendingAccountabilities = useMemo(
    () => advanceAccountabilities.filter((aa) => aa.verification_status === 'MENUNGGU'),
    [advanceAccountabilities],
  );

  const handleGiveAdvance = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('give');
    setErrorMsg(null);
    try {
      await giveAndPostAdvance(profile, previewMode, {
        fiscalYearId: selectedFiscalYearId,
        fundingSourceId: giveForm.fundingSourceId || fundingSources[0]?.id || '',
        subActivityId: giveForm.subActivityId || subActivities[0]?.id || '',
        accountId: giveForm.accountId || null,
        pptkId: giveForm.pptkId || pptkProfiles[0]?.id || profile.id,
        givenDate: giveForm.givenDate,
        proofNumber: giveForm.proofNumber,
        purpose: giveForm.purpose,
        paymentMethod: giveForm.paymentMethod,
        bankAccountId: giveForm.bankAccountId || null,
        cashAccountId: giveForm.cashAccountId || null,
        amount: Number(giveForm.amount),
        notes: giveForm.notes,
      });
      await onDataChanged();
      setShowGiveModal(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memberikan & membukukan panjar.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSubmitSettle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settleTarget) return;
    setBusyId(settleTarget.id);
    setErrorMsg(null);
    try {
      const created = await submitAdvanceAccountability(profile, previewMode, {
        advanceId: settleTarget.id,
        entryKind: settleForm.entryKind,
        recordDate: settleForm.recordDate,
        proofNumber: settleForm.proofNumber,
        subActivityId: settleForm.subActivityId || settleTarget.sub_activity_id,
        accountId: settleForm.accountId || settleTarget.account_id,
        paymentMethod:
          settleForm.entryKind === 'PERTANGGUNGJAWABAN' ? null : settleForm.paymentMethod,
        bankAccountId:
          settleForm.entryKind !== 'PERTANGGUNGJAWABAN' &&
          settleForm.paymentMethod === 'Transfer Bank'
            ? bankAccounts[0]?.id ?? null
            : null,
        cashAccountId:
          settleForm.entryKind !== 'PERTANGGUNGJAWABAN' &&
          settleForm.paymentMethod === 'Kas Tunai'
            ? cashAccounts[0]?.id ?? null
            : null,
        amount: Number(settleForm.amount),
        description: settleForm.description,
      });

      if (isBpp && settleForm.entryKind !== 'PERTANGGUNGJAWABAN') {
        await verifyAndPostAdvanceSettlement(
          profile,
          previewMode,
          created.id,
          'DISETUJUI',
          'Disetujui & dibukukan langsung oleh BPP',
        );
      }

      await onDataChanged();
      setSettleTarget(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan penyelesaian panjar.');
    } finally {
      setBusyId(null);
    }
  };

  const handleVerifyAcct = async (acctId: string, status: 'DISETUJUI' | 'DITOLAK') => {
    setBusyId(acctId);
    setErrorMsg(null);
    try {
      await verifyAndPostAdvanceSettlement(
        profile,
        previewMode,
        acctId,
        status,
        status === 'DISETUJUI' ? 'SPJ panjar lengkap dan sah' : 'Perlu perbaikan bukti SPJ panjar',
      );
      await onDataChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memverifikasi panjar.');
    } finally {
      setBusyId(null);
    }
  };

  const buildPayload = () => ({
    title: 'BUKU PEMBANTU PANJAR BENDAHARA PENGELUARAN PEMBANTU',
    subtitle: `Tahun Anggaran ${activeYear} · Pemberian & Pertanggungjawaban Panjar PPTK`,
    periodLabel: `Tahun Anggaran ${activeYear}`,
    unitName: profile.bidang,
    printedBy: `${profile.full_name} (${profile.nip || 'BPP'})`,
    columns: [
      { key: 'tanggal', label: 'Tanggal Pemberian', align: 'left' as const },
      { key: 'bukti', label: 'No. Bukti', align: 'left' as const },
      { key: 'pptk', label: 'Nama PPTK', align: 'left' as const },
      { key: 'subkegiatan', label: 'Subkegiatan', align: 'left' as const },
      { key: 'tujuan', label: 'Tujuan Panjar', align: 'left' as const },
      { key: 'diberikan', label: 'Nilai Diberikan', align: 'right' as const, isCurrency: true },
      { key: 'spj', label: 'Pertanggungjawaban', align: 'right' as const, isCurrency: true },
      { key: 'kembali', label: 'Pengembalian Sisa', align: 'right' as const, isCurrency: true },
      { key: 'saldo', label: 'Saldo Panjar', align: 'right' as const, isCurrency: true },
      { key: 'status', label: 'Status', align: 'left' as const },
    ],
    rows: scopedAdvances.map((adv) => ({
      tanggal: adv.given_date,
      bukti: adv.proof_number || adv.advance_number,
      pptk: profMap.get(adv.pptk_id)?.full_name ?? '-',
      subkegiatan: subMap.get(adv.sub_activity_id)?.name ?? '-',
      tujuan: adv.purpose,
      diberikan: adv.given_amount + adv.topup_amount,
      spj: adv.accounted_amount,
      kembali: adv.returned_amount,
      saldo: computeAdvanceRemaining(adv),
      status: ADVANCE_STATUS_LABELS[adv.status] ?? adv.status,
    })),
    summaryItems: [
      {
        label: 'Total Saldo Panjar Belum Selesai',
        value: scopedAdvances.reduce((s, a) => s + Math.max(0, computeAdvanceRemaining(a)), 0),
        isCurrency: true,
      },
    ],
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-6 py-4">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">Buku Pembantu Panjar</h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Pemantauan panjar kerja PPTK: pemberian panjar, pengesahan pertanggungjawaban SPJ ke SRO, pengembalian sisa, dan tambahan pembayaran
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isBpp && (
            <>
              <button
                type="button"
                onClick={() => setViewMode('register')}
                className={`rounded-lg px-3 py-2 text-xs font-medium ${
                  viewMode === 'register'
                    ? 'bg-[#0F2544] dark:bg-[#7C3AED] text-white'
                    : 'border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] text-slate-700 dark:text-slate-200'
                }`}
              >
                Register Panjar
              </button>
              <button
                type="button"
                onClick={() => setViewMode('ledger')}
                className={`rounded-lg px-3 py-2 text-xs font-medium ${
                  viewMode === 'ledger'
                    ? 'bg-[#0F2544] dark:bg-[#7C3AED] text-white'
                    : 'border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] text-slate-700 dark:text-slate-200'
                }`}
              >
                Mutasi Buku Panjar ({ledger.rows.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  setShowGiveModal(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0284C7] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0369A1]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Berikan Panjar</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => printReportToPdf(buildPayload())}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>PDF</span>
          </button>
          <button
            type="button"
            onClick={() => exportReportToExcel(buildPayload(), `Buku_Pembantu_Panjar_${activeYear}`)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>Excel</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-red-200 dark:border-rose-500/30 bg-red-50 dark:bg-rose-500/10 px-4 py-3 text-xs text-red-900 dark:text-rose-200">
          {errorMsg}
        </div>
      )}

      {/* Antrean Verifikasi Pertanggungjawaban Panjar (Khusus BPP) */}
      {isBpp && pendingAccountabilities.length > 0 && (
        <section className="rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50/60 dark:bg-amber-500/10 p-5 space-y-3">
          <div className="text-xs font-bold text-slate-900 dark:text-white">
            Menunggu Verifikasi & Pembukuan Panjar ({pendingAccountabilities.length})
          </div>
          <div className="divide-y divide-amber-200/70 dark:divide-amber-500/20">
            {pendingAccountabilities.map((aa) => {
              const adv = advanceRecords.find((a) => a.id === aa.advance_id);
              return (
                <div
                  key={aa.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-xs"
                >
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {adv?.advance_number ?? '-'} · {aa.entry_kind} · Bukti {aa.proof_number}
                    </div>
                    <div className="text-slate-600 dark:text-slate-300">
                      {aa.record_date} · {aa.description}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                      {formatRupiah(aa.amount)}
                    </span>
                    <button
                      type="button"
                      disabled={busyId === aa.id}
                      onClick={() => void handleVerifyAcct(aa.id, 'DISETUJUI')}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#0D9488] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-teal-700"
                    >
                      <Check className="h-3 w-3" />
                      <span>Setujui & Bukukan</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyId === aa.id}
                      onClick={() => void handleVerifyAcct(aa.id, 'DITOLAK')}
                      className="rounded-lg border border-red-200 dark:border-rose-500/30 bg-white dark:bg-[#1D213B] px-2.5 py-1.5 text-[11px] font-medium text-red-700 dark:text-rose-300 hover:bg-red-50 dark:hover:bg-rose-500/15"
                    >
                      Tolak
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {viewMode === 'register' ? (
        <>
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-3">
            {[
              ['all', 'Semua Status'],
              ['BELUM_DIPERTANGGUNGJAWABKAN', 'Belum SPJ'],
              ['SEBAGIAN_DIPERTANGGUNGJAWABKAN', 'Sebagian SPJ'],
              ['ADA_SISA_DIKEMBALIKAN', 'Ada Sisa / Berproses'],
              ['SUDAH_DIPERTANGGUNGJAWABKAN', 'Lunas / Selesai'],
            ].map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setStatusFilter(val)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                  statusFilter === val
                    ? 'bg-[#0F2544] dark:bg-[#7C3AED] text-white'
                    : 'bg-slate-100 dark:bg-[#252A4B] text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-[#323863]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <section className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] font-semibold text-slate-700 dark:text-slate-200">
                    <th className="px-4 py-3 whitespace-nowrap">Tgl Pemberian</th>
                    <th className="px-4 py-3 whitespace-nowrap">No. Bukti</th>
                    <th className="px-4 py-3">PPTK & Subkegiatan</th>
                    <th className="px-4 py-3">Tujuan Panjar</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">Diberikan</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">Pertanggungjawaban</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">Pengembalian Sisa</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">Saldo Panjar</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                  {scopedAdvances.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="px-6 py-10 text-center text-slate-500 dark:text-slate-400">
                        Belum ada data panjar pada filter ini.
                      </td>
                    </tr>
                  ) : (
                    scopedAdvances.map((adv) => {
                      const rem = computeAdvanceRemaining(adv);
                      const sub = subMap.get(adv.sub_activity_id);
                      const pptk = profMap.get(adv.pptk_id);
                      return (
                        <tr key={adv.id} className="hover:bg-slate-50/80 dark:hover:bg-[#242847]/80">
                          <td className="px-4 py-3 font-mono text-slate-700 dark:text-slate-200 tabular-nums whitespace-nowrap">
                            {adv.given_date}
                          </td>
                          <td className="px-4 py-3 font-mono font-semibold text-[#0F2544] dark:text-violet-300 whitespace-nowrap">
                            {adv.proof_number || adv.advance_number}
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-medium text-slate-900 dark:text-white">
                              {pptk?.full_name ?? '-'}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">{sub?.name ?? '-'}</div>
                          </td>
                          <td className="px-4 py-3 text-slate-800 dark:text-slate-100">{adv.purpose}</td>
                          <td className="px-4 py-3 text-right font-mono text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                            {formatRupiah(adv.given_amount + adv.topup_amount)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-[#0D9488] dark:text-teal-400 tabular-nums whitespace-nowrap">
                            {formatRupiah(adv.accounted_amount)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-[#0284C7] dark:text-sky-400 tabular-nums whitespace-nowrap">
                            {formatRupiah(adv.returned_amount)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-bold text-[#0F2544] dark:text-violet-300 tabular-nums whitespace-nowrap">
                            {formatRupiah(rem)}
                          </td>
                          <td className="px-4 py-3 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                            {ADVANCE_STATUS_LABELS[adv.status] ?? adv.status}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            {rem > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setErrorMsg(null);
                                  setSettleTarget(adv);
                                  setSettleForm({
                                    entryKind: 'PERTANGGUNGJAWABAN',
                                    recordDate: new Date().toISOString().slice(0, 10),
                                    proofNumber: '',
                                    subActivityId: adv.sub_activity_id,
                                    accountId: adv.account_id ?? budgetAccounts[0]?.id ?? '',
                                    paymentMethod: adv.payment_method,
                                    amount: rem,
                                    description: '',
                                  });
                                }}
                                className="rounded-lg bg-[#0F2544] dark:bg-[#7C3AED] px-3 py-1.5 text-[11px] font-medium text-white hover:bg-[#16335B] dark:hover:bg-[#6D28D9]"
                              >
                                {isBpp ? 'Selesaikan / SPJ' : 'Ajukan SPJ Panjar'}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : (
        <section className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] font-semibold text-slate-700 dark:text-slate-200">
                  <th className="px-4 py-3">Tanggal</th>
                  <th className="px-4 py-3">No. Bukti</th>
                  <th className="px-4 py-3">Uraian Mutasi Panjar</th>
                  <th className="px-4 py-3 text-right">Panjar Diberikan</th>
                  <th className="px-4 py-3 text-right">SPJ / Pengembalian</th>
                  <th className="px-4 py-3 text-right">Saldo Panjar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                {ledger.rows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-6 py-10 text-center text-slate-500 dark:text-slate-400">
                      Belum ada mutasi Buku Pembantu Panjar.
                    </td>
                  </tr>
                ) : (
                  ledger.rows.map(({ entry, runningBalance }) => (
                    <tr key={entry.id} className="hover:bg-slate-50/80 dark:hover:bg-[#242847]/80">
                      <td className="px-4 py-3 font-mono text-slate-700 dark:text-slate-200 tabular-nums whitespace-nowrap">
                        {entry.entry_date}
                      </td>
                      <td className="px-4 py-3 font-mono font-medium text-[#0F2544] dark:text-violet-300 whitespace-nowrap">
                        {entry.proof_number || entry.source_number}
                      </td>
                      <td className="px-4 py-3 text-slate-900 dark:text-white">{entry.description}</td>
                      <td className="px-4 py-3 text-right font-mono text-[#D97706] dark:text-amber-400 tabular-nums">
                        {entry.expense_amount > 0 ? formatRupiah(entry.expense_amount) : '-'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-[#0D9488] dark:text-teal-400 tabular-nums">
                        {entry.receipt_amount > 0 ? formatRupiah(entry.receipt_amount) : '-'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-[#0F2544] dark:text-violet-300 tabular-nums">
                        {formatRupiah(runningBalance)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Modal Pemberian Panjar Baru (BPP) */}
      {showGiveModal && isBpp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={(e) => void handleGiveAdvance(e)}
            className="w-full max-w-xl rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Pemberian Panjar Kerja PPTK
              </h3>
              <button
                type="button"
                onClick={() => setShowGiveModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-[#2A2F54]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {errorMsg && (
              <div className="rounded-lg border border-red-200 dark:border-rose-500/30 bg-red-50 dark:bg-rose-500/10 px-3 py-2 text-xs text-red-800 dark:text-rose-200">
                {errorMsg}
              </div>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-xs text-slate-700 dark:text-slate-200">
                <span className="mb-1 block font-medium">PPTK Penerima Panjar</span>
                <select
                  required
                  value={giveForm.pptkId}
                  onChange={(e) => setGiveForm((p) => ({ ...p, pptkId: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
                >
                  {pptkProfiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name} ({p.role})
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-xs text-slate-700 dark:text-slate-200">
                <span className="mb-1 block font-medium">Subkegiatan</span>
                <select
                  required
                  value={giveForm.subActivityId}
                  onChange={(e) => setGiveForm((p) => ({ ...p, subActivityId: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
                >
                  {subActivities.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} · {s.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-xs text-slate-700 dark:text-slate-200">
                <span className="mb-1 block font-medium">Sumber Dana</span>
                <select
                  required
                  value={giveForm.fundingSourceId}
                  onChange={(e) =>
                    setGiveForm((p) => ({ ...p, fundingSourceId: e.target.value }))
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
                >
                  {fundingSources.map((fs) => (
                    <option key={fs.id} value={fs.id}>
                      {fs.code} · {fs.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-xs text-slate-700 dark:text-slate-200">
                <span className="mb-1 block font-medium">Kode Rekening Perkiraan</span>
                <select
                  value={giveForm.accountId}
                  onChange={(e) => setGiveForm((p) => ({ ...p, accountId: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
                >
                  {budgetAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.code} · {acc.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-xs text-slate-700 dark:text-slate-200">
                <span className="mb-1 block font-medium">Tanggal Pemberian</span>
                <input
                  type="date"
                  required
                  value={giveForm.givenDate}
                  onChange={(e) => setGiveForm((p) => ({ ...p, givenDate: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
                />
              </label>

              <label className="text-xs text-slate-700 dark:text-slate-200">
                <span className="mb-1 block font-medium">Metode Pencairan</span>
                <select
                  value={giveForm.paymentMethod}
                  onChange={(e) =>
                    setGiveForm((p) => ({
                      ...p,
                      paymentMethod: e.target.value as 'Kas Tunai' | 'Transfer Bank',
                    }))
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
                >
                  <option value="Kas Tunai">Kas Tunai</option>
                  <option value="Transfer Bank">Transfer Bank</option>
                </select>
              </label>

              <label className="text-xs text-slate-700 dark:text-slate-200">
                <span className="mb-1 block font-medium">Nominal Panjar (Rp)</span>
                <input
                  type="number"
                  min={1}
                  required
                  value={giveForm.amount || ''}
                  onChange={(e) => setGiveForm((p) => ({ ...p, amount: Number(e.target.value) }))}
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-xs"
                />
              </label>

              <label className="text-xs text-slate-700 dark:text-slate-200">
                <span className="mb-1 block font-medium">Nomor Bukti / Kuitansi Panjar</span>
                <input
                  type="text"
                  required
                  value={giveForm.proofNumber}
                  onChange={(e) => setGiveForm((p) => ({ ...p, proofNumber: e.target.value }))}
                  placeholder="KUI-PJR-001"
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
                />
              </label>
            </div>

            <label className="block text-xs text-slate-700 dark:text-slate-200">
              <span className="mb-1 block font-medium">Tujuan / Uraian Panjar</span>
              <input
                type="text"
                required
                value={giveForm.purpose}
                onChange={(e) => setGiveForm((p) => ({ ...p, purpose: e.target.value }))}
                placeholder="Panjar perjalanan dinas bimbingan teknis puskesmas"
                className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
              />
            </label>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowGiveModal(false)}
                className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-4 py-2 text-xs font-medium"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busyId === 'give'}
                className="rounded-lg bg-[#0284C7] px-4 py-2 text-xs font-semibold text-white"
              >
                {busyId === 'give' ? 'Membukukan...' : 'Berikan & Bukukan Panjar'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Pertanggungjawaban / Pengembalian Sisa / Tambahan Panjar */}
      {settleTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={(e) => void handleSubmitSettle(e)}
            className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Penyelesaian Panjar · {settleTarget.advance_number}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Sisa Panjar Saat Ini:{' '}
                  <strong className="font-mono">
                    {formatRupiah(computeAdvanceRemaining(settleTarget))}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSettleTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-[#2A2F54]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {errorMsg && (
              <div className="rounded-lg border border-red-200 dark:border-rose-500/30 bg-red-50 dark:bg-rose-500/10 px-3 py-2 text-xs text-red-800 dark:text-rose-200">
                {errorMsg}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-xs text-slate-700 dark:text-slate-200">
                <span className="mb-1 block font-medium">Jenis Penyelesaian</span>
                <select
                  value={settleForm.entryKind}
                  onChange={(e) =>
                    setSettleForm((p) => ({
                      ...p,
                      entryKind: e.target.value as
                        | 'PERTANGGUNGJAWABAN'
                        | 'PENGEMBALIAN_SISA'
                        | 'TAMBAHAN_PEMBAYARAN',
                    }))
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
                >
                  <option value="PERTANGGUNGJAWABAN">Pertanggungjawaban SPJ Panjar</option>
                  {isBpp && (
                    <>
                      <option value="PENGEMBALIAN_SISA">Pengembalian Sisa Panjar</option>
                      <option value="TAMBAHAN_PEMBAYARAN">Tambahan Pembayaran Kekurangan</option>
                    </>
                  )}
                </select>
              </label>

              <label className="text-xs text-slate-700 dark:text-slate-200">
                <span className="mb-1 block font-medium">Tanggal Dokumen</span>
                <input
                  type="date"
                  required
                  value={settleForm.recordDate}
                  onChange={(e) => setSettleForm((p) => ({ ...p, recordDate: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
                />
              </label>

              <label className="text-xs text-slate-700 dark:text-slate-200">
                <span className="mb-1 block font-medium">Nominal (Rp)</span>
                <input
                  type="number"
                  min={1}
                  required
                  value={settleForm.amount || ''}
                  onChange={(e) => setSettleForm((p) => ({ ...p, amount: Number(e.target.value) }))}
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 font-mono text-xs"
                />
              </label>

              <label className="text-xs text-slate-700 dark:text-slate-200">
                <span className="mb-1 block font-medium">Nomor Bukti SPJ / Setor</span>
                <input
                  type="text"
                  required
                  value={settleForm.proofNumber}
                  onChange={(e) => setSettleForm((p) => ({ ...p, proofNumber: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
                />
              </label>

              {settleForm.entryKind === 'PERTANGGUNGJAWABAN' ? (
                <label className="text-xs text-slate-700 dark:text-slate-200 sm:col-span-2">
                  <span className="mb-1 block font-medium">Kode Rekening Belanja SRO</span>
                  <select
                    value={settleForm.accountId}
                    onChange={(e) => setSettleForm((p) => ({ ...p, accountId: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
                  >
                    {budgetAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.code} · {acc.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <label className="text-xs text-slate-700 dark:text-slate-200 sm:col-span-2">
                  <span className="mb-1 block font-medium">Akun Kas / Bank Penyelesaian</span>
                  <select
                    value={settleForm.paymentMethod}
                    onChange={(e) =>
                      setSettleForm((p) => ({
                        ...p,
                        paymentMethod: e.target.value as 'Kas Tunai' | 'Transfer Bank',
                      }))
                    }
                    className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
                  >
                    <option value="Kas Tunai">Kas Tunai BPP</option>
                    <option value="Transfer Bank">Rekening Bank BPP</option>
                  </select>
                </label>
              )}
            </div>

            <label className="block text-xs text-slate-700 dark:text-slate-200">
              <span className="mb-1 block font-medium">Uraian</span>
              <input
                type="text"
                required
                value={settleForm.description}
                onChange={(e) => setSettleForm((p) => ({ ...p, description: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
              />
            </label>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSettleTarget(null)}
                className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-4 py-2 text-xs font-medium"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busyId === settleTarget.id}
                className="rounded-lg bg-[#0F2544] dark:bg-[#7C3AED] px-4 py-2 text-xs font-semibold text-white"
              >
                {busyId === settleTarget.id
                  ? 'Menyimpan...'
                  : isBpp && settleForm.entryKind !== 'PERTANGGUNGJAWABAN'
                    ? 'Simpan & Bukukan'
                    : 'Kirim untuk Verifikasi BPP'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
