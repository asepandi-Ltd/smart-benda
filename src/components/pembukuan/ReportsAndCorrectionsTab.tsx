import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Printer,
  RotateCcw,
  X,
} from 'lucide-react';
import {
  INDONESIAN_MONTHS,
  computeAdvanceRemaining,
  computeBookkeepingBalances,
  computeLedgerWithFilters,
  formatPeriodLabel,
  getMonthDateBounds,
  isPeriodLockedForDate,
} from '../../lib/bookkeepingEngine.ts';
import {
  exportReportToExcel,
  printReportToPdf,
  type TabularReportPayload,
} from '../../lib/bookkeepingExport.ts';
import { formatDateTimeID, formatRupiah } from '../../lib/format.ts';
import { reverseBookkeepingBatch } from '../../services/bookkeepingService.ts';
import type {
  AdvanceRecord,
  AuditLog,
  BankAccount,
  BookkeepingEntry,
  BookkeepingPeriod,
  BookkeepingPostingBatch,
  BudgetAccount,
  CashAccount,
  CashExamination,
  FiscalYear,
  FundingSource,
  Profile,
  SubActivityItem,
  TaxRecord,
} from '../../types/smartbpp.ts';

interface LaporanPembukuanTabProps {
  profile: Profile;
  fiscalYears: FiscalYear[];
  selectedFiscalYearId: string;
  fundingSources: FundingSource[];
  subActivities: SubActivityItem[];
  budgetAccounts: BudgetAccount[];
  profiles: Profile[];
  bankAccounts: BankAccount[];
  cashAccounts: CashAccount[];
  periods: BookkeepingPeriod[];
  cashExaminations: CashExamination[];
  taxRecords: TaxRecord[];
  advanceRecords: AdvanceRecord[];
  entries: BookkeepingEntry[];
}

export function LaporanPembukuanTab({
  profile,
  fiscalYears,
  selectedFiscalYearId,
  fundingSources,
  subActivities,
  budgetAccounts,
  profiles,
  bankAccounts,
  cashAccounts,
  periods,
  cashExaminations,
  taxRecords,
  advanceRecords,
  entries,
}: LaporanPembukuanTabProps) {
  const activeYear =
    fiscalYears.find((f) => f.id === selectedFiscalYearId)?.year ?? new Date().getFullYear();

  const [month, setMonth] = useState<number | 'all'>('all');
  const [fundingSourceId, setFundingSourceId] = useState('all');
  const [subActivityId, setSubActivityId] = useState('all');

  const fsMap = useMemo(() => new Map(fundingSources.map((f) => [f.id, f])), [fundingSources]);
  const subMap = useMemo(() => new Map(subActivities.map((s) => [s.id, s])), [subActivities]);
  const accMap = useMemo(() => new Map(budgetAccounts.map((a) => [a.id, a])), [budgetAccounts]);
  const profMap = useMemo(() => new Map(profiles.map((p) => [p.id, p])), [profiles]);

  const periodLabel =
    month === 'all' ? `Tahun Anggaran ${activeYear}` : formatPeriodLabel(activeYear, month);

  const buildReport = (reportId: number): TabularReportPayload => {
    const baseMeta = {
      periodLabel,
      unitName: profile.bidang,
      printedBy: `${profile.full_name} (${profile.nip || 'BPP'})`,
    };

    if (reportId === 1 || reportId === 2 || reportId === 3 || reportId === 4) {
      const mapBook = {
        1: { book: 'BKU' as const, title: 'LAPORAN BUKU KAS UMUM (BKU)' },
        2: { book: 'BANK' as const, title: 'LAPORAN BUKU PEMBANTU BANK' },
        3: { book: 'KAS_TUNAI' as const, title: 'LAPORAN BUKU PEMBANTU KAS TUNAI' },
        4: { book: 'PAJAK' as const, title: 'LAPORAN BUKU PEMBANTU PAJAK' },
      }[reportId];

      const res = computeLedgerWithFilters({
        allEntries: entries,
        bookType: mapBook.book,
        fiscalYearId: selectedFiscalYearId,
        month,
        year: activeYear,
        fundingSourceId,
      });

      return {
        ...baseMeta,
        title: mapBook.title,
        subtitle: `Tahun Anggaran ${activeYear} · Permendagri Nomor 77 Tahun 2020`,
        columns: [
          { key: 'tanggal', label: 'Tanggal', align: 'left' },
          { key: 'bukti', label: 'No. Bukti', align: 'left' },
          { key: 'uraian', label: 'Uraian', align: 'left' },
          { key: 'penerimaan', label: 'Penerimaan', align: 'right', isCurrency: true },
          { key: 'pengeluaran', label: 'Pengeluaran', align: 'right', isCurrency: true },
          { key: 'saldo', label: 'Saldo', align: 'right', isCurrency: true },
        ],
        rows: res.rows.map((r) => ({
          tanggal: r.entry.entry_date,
          bukti: r.entry.proof_number || r.entry.entry_code,
          uraian: r.entry.description,
          penerimaan: r.entry.receipt_amount,
          pengeluaran: r.entry.expense_amount,
          saldo: r.runningBalance,
        })),
        summaryItems: [
          { label: 'Saldo Awal', value: res.openingBalance, isCurrency: true },
          { label: 'Total Penerimaan', value: res.totalReceipt, isCurrency: true },
          { label: 'Total Pengeluaran', value: res.totalExpense, isCurrency: true },
          { label: 'Saldo Akhir', value: res.closingBalance, isCurrency: true },
        ],
      };
    }

    if (reportId === 5) {
      const bounds = month === 'all' ? null : getMonthDateBounds(activeYear, month);
      return {
        ...baseMeta,
        title: 'LAPORAN BUKU PEMBANTU PANJAR',
        subtitle: `Tahun Anggaran ${activeYear} · Status Panjar Kerja PPTK`,
        columns: [
          { key: 'tanggal', label: 'Tanggal', align: 'left' },
          { key: 'nomor', label: 'No. Bukti', align: 'left' },
          { key: 'pptk', label: 'PPTK', align: 'left' },
          { key: 'diberikan', label: 'Diberikan', align: 'right', isCurrency: true },
          { key: 'spj', label: 'Pertanggungjawaban', align: 'right', isCurrency: true },
          { key: 'kembali', label: 'Pengembalian', align: 'right', isCurrency: true },
          { key: 'sisa', label: 'Saldo Panjar', align: 'right', isCurrency: true },
        ],
        rows: advanceRecords
          .filter((a) => {
            if (a.fiscal_year_id !== selectedFiscalYearId) return false;
            if (bounds && (a.given_date < bounds.startDate || a.given_date > bounds.endDate)) {
              return false;
            }
            if (fundingSourceId !== 'all' && a.funding_source_id !== fundingSourceId) return false;
            if (subActivityId !== 'all' && a.sub_activity_id !== subActivityId) return false;
            return true;
          })
          .map((a) => ({
            tanggal: a.given_date,
            nomor: a.proof_number || a.advance_number,
            pptk: profMap.get(a.pptk_id)?.full_name ?? '-',
            diberikan: a.given_amount + a.topup_amount,
            spj: a.accounted_amount,
            kembali: a.returned_amount,
            sisa: computeAdvanceRemaining(a),
          })),
      };
    }

    if (reportId === 6) {
      const sro = computeLedgerWithFilters({
        allEntries: entries,
        bookType: 'SUB_RINCIAN_OBJEK',
        fiscalYearId: selectedFiscalYearId,
        month,
        year: activeYear,
        fundingSourceId,
        subActivityId,
      });
      return {
        ...baseMeta,
        title: 'LAPORAN BUKU PEMBANTU SUB RINCIAN OBJEK BELANJA',
        subtitle: `Tahun Anggaran ${activeYear} · Realisasi Bruto UP/GU/TU & LS`,
        columns: [
          { key: 'tanggal', label: 'Tanggal', align: 'left' },
          { key: 'rekening', label: 'Kode Rekening', align: 'left' },
          { key: 'sub', label: 'Subkegiatan', align: 'left' },
          { key: 'uraian', label: 'Uraian Belanja', align: 'left' },
          { key: 'mekanisme', label: 'Mekanisme', align: 'left' },
          { key: 'nilai', label: 'Nilai Realisasi', align: 'right', isCurrency: true },
        ],
        rows: sro.rows.map(({ entry }) => ({
          tanggal: entry.entry_date,
          rekening: entry.account_id ? (accMap.get(entry.account_id)?.code ?? '-') : '-',
          sub: entry.sub_activity_id ? (subMap.get(entry.sub_activity_id)?.name ?? '-') : '-',
          uraian: entry.description,
          mekanisme: entry.mechanism,
          nilai: entry.expense_amount - entry.receipt_amount,
        })),
      };
    }

    if (reportId === 7) {
      const bal = computeBookkeepingBalances({
        entries,
        bankAccounts,
        cashAccounts,
        fiscalYearId: selectedFiscalYearId,
      });
      const scopedPeriods = periods.filter((p) => p.fiscal_year_id === selectedFiscalYearId);
      return {
        ...baseMeta,
        title: 'LAPORAN PENUTUPAN BUKU BULANAN BPP',
        subtitle: `Tahun Anggaran ${activeYear}`,
        columns: [
          { key: 'periode', label: 'Periode', align: 'left' },
          { key: 'status', label: 'Status', align: 'left' },
          { key: 'bku', label: 'Saldo BKU', align: 'right', isCurrency: true },
          { key: 'bank', label: 'Saldo Bank', align: 'right', isCurrency: true },
          { key: 'kas', label: 'Saldo Kas Tunai', align: 'right', isCurrency: true },
          { key: 'pajak', label: 'Pajak Belum Setor', align: 'right', isCurrency: true },
        ],
        rows:
          scopedPeriods.length > 0
            ? scopedPeriods.map((p) => ({
                periode: p.period_label,
                status: p.status,
                bku: p.closing_bku_balance,
                bank: p.closing_bank_balance,
                kas: p.closing_cash_balance,
                pajak: p.closing_tax_balance,
              }))
            : [
                {
                  periode: periodLabel,
                  status: 'BERJALAN',
                  bku: bal.bkuBalance,
                  bank: bal.bankBalance,
                  kas: bal.cashBalance,
                  pajak: bal.taxBalance,
                },
              ],
      };
    }

    if (reportId === 8) {
      const exams = cashExaminations.filter((c) => c.fiscal_year_id === selectedFiscalYearId);
      return {
        ...baseMeta,
        title: 'BERITA ACARA PEMERIKSAAN KAS BPP',
        subtitle: `Tahun Anggaran ${activeYear}`,
        columns: [
          { key: 'nomor', label: 'No. BAP', align: 'left' },
          { key: 'tanggal', label: 'Tanggal', align: 'left' },
          { key: 'kasSistem', label: 'Kas Sistem', align: 'right', isCurrency: true },
          { key: 'kasFisik', label: 'Kas Fisik', align: 'right', isCurrency: true },
          { key: 'selisihKas', label: 'Selisih Kas', align: 'right', isCurrency: true },
          { key: 'pemeriksa', label: 'Pemeriksa', align: 'left' },
        ],
        rows: exams.map((e) => ({
          nomor: e.document_number,
          tanggal: e.examination_date,
          kasSistem: e.system_cash_balance,
          kasFisik: e.physical_cash_total,
          selisihKas: e.cash_difference,
          pemeriksa: e.supervisor_name,
        })),
      };
    }

    if (reportId === 9) {
      const bounds = month === 'all' ? null : getMonthDateBounds(activeYear, month);
      const scopedSources =
        fundingSourceId === 'all'
          ? fundingSources
          : fundingSources.filter((fs) => fs.id === fundingSourceId);
      return {
        ...baseMeta,
        title: 'REKAPITULASI REALISASI PEMBUKUAN PER SUMBER DANA',
        subtitle: `Tahun Anggaran ${activeYear}`,
        columns: [
          { key: 'kode', label: 'Kode', align: 'left' },
          { key: 'sumber', label: 'Sumber Dana', align: 'left' },
          { key: 'terima', label: 'SP2D Diterima', align: 'right', isCurrency: true },
          { key: 'upgutu', label: 'Realisasi UP/GU/TU', align: 'right', isCurrency: true },
          { key: 'ls', label: 'Realisasi LS', align: 'right', isCurrency: true },
          { key: 'total', label: 'Total Belanja', align: 'right', isCurrency: true },
        ],
        rows: scopedSources.map((fs) => {
          const fsEntries = entries.filter((e) => {
            if (e.fiscal_year_id !== selectedFiscalYearId) return false;
            if (e.funding_source_id !== fs.id) return false;
            if (bounds && (e.entry_date < bounds.startDate || e.entry_date > bounds.endDate)) {
              return false;
            }
            if (subActivityId !== 'all' && e.sub_activity_id !== subActivityId) return false;
            return true;
          });
          const diterima = fsEntries
            .filter((e) => e.book_type === 'BANK' && e.event_type === 'PENERIMAAN_SP2D')
            .reduce((s, e) => s + e.receipt_amount, 0);
          const sro = fsEntries.filter((e) => e.book_type === 'SUB_RINCIAN_OBJEK');
          const upgutu = sro
            .filter((e) => e.mechanism !== 'LS' && !e.is_ls_non_cash)
            .reduce((s, e) => s + e.expense_amount - e.receipt_amount, 0);
          const ls = sro
            .filter((e) => e.mechanism === 'LS' || e.is_ls_non_cash)
            .reduce((s, e) => s + e.expense_amount - e.receipt_amount, 0);
          return {
            kode: fs.code,
            sumber: fs.name,
            terima: diterima,
            upgutu,
            ls,
            total: upgutu + ls,
          };
        }),
      };
    }

    // 10. Rekap per Subkegiatan
    const bounds = month === 'all' ? null : getMonthDateBounds(activeYear, month);
    const scopedSubs = subActivities.filter((sub) => {
      if (fundingSourceId !== 'all' && sub.funding_source_id !== fundingSourceId) return false;
      if (subActivityId !== 'all' && sub.id !== subActivityId) return false;
      return true;
    });
    return {
      ...baseMeta,
      title: 'REKAPITULASI REALISASI PEMBUKUAN PER SUBKEGIATAN',
      subtitle: `Tahun Anggaran ${activeYear}`,
      columns: [
        { key: 'kode', label: 'Kode Subkegiatan', align: 'left' },
        { key: 'nama', label: 'Nama Subkegiatan', align: 'left' },
        { key: 'sumber', label: 'Sumber Dana', align: 'left' },
        { key: 'pagu', label: 'Pagu', align: 'right', isCurrency: true },
        { key: 'realisasi', label: 'Realisasi Bruto', align: 'right', isCurrency: true },
        { key: 'sisa', label: 'Sisa Pagu', align: 'right', isCurrency: true },
      ],
      rows: scopedSubs.map((sub) => {
        const real = entries
          .filter((e) => {
            if (e.fiscal_year_id !== selectedFiscalYearId) return false;
            if (e.book_type !== 'SUB_RINCIAN_OBJEK') return false;
            if (e.sub_activity_id !== sub.id) return false;
            if (bounds && (e.entry_date < bounds.startDate || e.entry_date > bounds.endDate)) {
              return false;
            }
            return true;
          })
          .reduce((s, e) => s + e.expense_amount - e.receipt_amount, 0);
        return {
          kode: sub.code,
          nama: sub.name,
          sumber: fsMap.get(sub.funding_source_id)?.code ?? '-',
          pagu: sub.pagu_anggaran,
          realisasi: real,
          sisa: sub.pagu_anggaran - real,
        };
      }),
    };
  };

  const reports = [
    { id: 1, name: '1. Buku Kas Umum (BKU)', desc: 'Kronologis seluruh penerimaan & pengeluaran BPP + LS berpasangan' },
    { id: 2, name: '2. Buku Pembantu Bank', desc: 'Mutasi rekening giro bank BPP dan pergeseran kas' },
    { id: 3, name: '3. Buku Pembantu Kas Tunai', desc: 'Mutasi brankas kas tunai harian BPP' },
    { id: 4, name: '4. Buku Pembantu Pajak', desc: 'Pajak dipungut/dipotong & disetor beserta NTPN' },
    { id: 5, name: '5. Buku Pembantu Panjar', desc: 'Register pemberian, pertanggungjawaban & pengembalian panjar' },
    { id: 6, name: '6. Buku Pembantu Sub Rincian Objek Belanja', desc: 'Realisasi bruto belanja UP/GU/TU dan LS per rekening' },
    { id: 7, name: '7. Laporan Penutupan Buku Bulanan', desc: 'Ikhtisar penutupan periode bulanan dan saldo akhir' },
    { id: 8, name: '8. Berita Acara Pemeriksaan Kas', desc: 'Rekap hasil pemeriksaan kas fisik & perbandingan sistem' },
    { id: 9, name: '9. Rekapitulasi per Sumber Dana', desc: 'Realisasi SP2D dan belanja berdasarkan sumber dana APBD' },
    { id: 10, name: '10. Rekapitulasi per Subkegiatan', desc: 'Serapan bruto pembukuan dibandingkan pagu masing-masing subkegiatan' },
  ];

  const unremittedCount = taxRecords.filter((t) => t.status === 'BELUM_DISETOR').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-6 py-4">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Pusat Laporan Pembukuan Resmi (PDF & Excel)
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Cetak dan ekspor 10 laporan pertanggungjawaban pembukuan BPP sesuai Permendagri 77/2020 ({unremittedCount} pajak menunggu setor)
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-4 sm:grid-cols-3">
        <label className="text-xs text-slate-600 dark:text-slate-300">
          <span className="mb-1 block font-medium">Periode Bulan</span>
          <select
            value={month}
            onChange={(e) => setMonth(e.target.value === 'all' ? 'all' : Number(e.target.value))}
            className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
          >
            <option value="all">Semua Bulan ({activeYear})</option>
            {INDONESIAN_MONTHS.map((m, idx) => (
              <option key={m} value={idx + 1}>
                {m}
              </option>
            ))}
          </select>
        </label>

        <label className="text-xs text-slate-600 dark:text-slate-300">
          <span className="mb-1 block font-medium">Filter Sumber Dana</span>
          <select
            value={fundingSourceId}
            onChange={(e) => setFundingSourceId(e.target.value)}
            className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
          >
            <option value="all">Semua Sumber Dana</option>
            {fundingSources.map((fs) => (
              <option key={fs.id} value={fs.id}>
                {fs.code} · {fs.name}
              </option>
            ))}
          </select>
        </label>

        <label className="text-xs text-slate-600 dark:text-slate-300">
          <span className="mb-1 block font-medium">Filter Subkegiatan</span>
          <select
            value={subActivityId}
            onChange={(e) => setSubActivityId(e.target.value)}
            className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
          >
            <option value="all">Semua Subkegiatan</option>
            {subActivities.map((s) => (
              <option key={s.id} value={s.id}>
                {s.code} · {s.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {reports.map((rep) => (
          <div
            key={rep.id}
            className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-5"
          >
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold text-slate-900 dark:text-white">{rep.name}</div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{rep.desc}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => printReportToPdf(buildReport(rep.id))}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242847]"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>PDF</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  exportReportToExcel(buildReport(rep.id), `Laporan_BPP_${rep.id}_${activeYear}`)
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2544] dark:bg-[#7C3AED] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#16335B] dark:hover:bg-[#6D28D9]"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <span>Excel</span>
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

interface RiwayatKoreksiTabProps {
  profile: Profile;
  previewMode: boolean;
  selectedFiscalYearId: string;
  periods: BookkeepingPeriod[];
  batches: BookkeepingPostingBatch[];
  auditLogs: AuditLog[];
  onDataChanged: () => Promise<void>;
}

export function RiwayatKoreksiTab({
  profile,
  previewMode,
  selectedFiscalYearId,
  periods,
  batches,
  auditLogs,
  onDataChanged,
}: RiwayatKoreksiTabProps) {
  const [reverseTarget, setReverseTarget] = useState<BookkeepingPostingBatch | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const scopedBatches = useMemo(
    () =>
      batches
        .filter((b) => b.fiscal_year_id === selectedFiscalYearId)
        .sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [batches, selectedFiscalYearId],
  );

  const bookkeepingAudits = useMemo(
    () =>
      auditLogs.filter((l) =>
        ['Pembukuan BPP', 'Koreksi Pembukuan', 'Penutupan Buku', 'Buku Pembantu Pajak', 'Buku Pembantu Panjar'].includes(
          l.module ?? '',
        ),
      ),
    [auditLogs],
  );

  const handleConfirmReverse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reverseTarget) return;
    setBusy(true);
    setFeedback(null);
    try {
      await reverseBookkeepingBatch(profile, previewMode, reverseTarget.id, reason);
      await onDataChanged();
      setReverseTarget(null);
      setReason('');
      setFeedback({
        type: 'ok',
        text: `Jurnal pembalikan untuk batch ${reverseTarget.batch_number} berhasil dicatat tanpa menghapus histori asli.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal membuat jurnal koreksi pembalikan.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] px-6 py-4">
        <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
          Riwayat Koreksi & Jurnal Pembalikan Pembukuan
        </h2>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          Transaksi yang sudah dibukukan tidak pernah dihapus; kesalahan dicatat melalui jurnal pembalikan resmi yang diblokir otomatis bila periode sudah dikunci
        </p>
      </div>

      {feedback && (
        <div
          className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs ${
            feedback.type === 'ok'
              ? 'border-teal-200 dark:border-teal-500/30 bg-teal-50 dark:bg-teal-500/10 text-teal-900 dark:text-teal-200'
              : 'border-red-200 dark:border-rose-500/30 bg-red-50 dark:bg-rose-500/10 text-red-900 dark:text-rose-200'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0D9488] dark:text-teal-400" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-rose-400" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      <section className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B]">
        <div className="border-b border-slate-200 dark:border-[#2B3052] px-6 py-3.5 text-xs font-bold text-slate-900 dark:text-white">
          Daftar Batch Posting & Koreksi Pembalikan
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-[#2B3052] bg-slate-50 dark:bg-[#171A30] font-semibold text-slate-700 dark:text-slate-200">
                <th className="px-4 py-3">Tanggal</th>
                <th className="px-4 py-3">Nomor Batch</th>
                <th className="px-4 py-3">Uraian & Alasan Koreksi</th>
                <th className="px-4 py-3 text-right">Total Penerimaan</th>
                <th className="px-4 py-3 text-right">Total Pengeluaran</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Aksi Koreksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
              {scopedBatches.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-10 text-center text-slate-500 dark:text-slate-400">
                    Belum ada batch posting pembukuan pada Tahun Anggaran ini.
                  </td>
                </tr>
              ) : (
                scopedBatches.map((b) => {
                  const lockedPeriod = isPeriodLockedForDate(
                    periods,
                    b.fiscal_year_id,
                    b.posting_date,
                  );
                  const canReverse =
                    b.bookkeeping_status === 'SUDAH_DIBUKUKAN' &&
                    b.source_type !== 'CORRECTION_REVERSAL' &&
                    !lockedPeriod;

                  return (
                    <tr key={b.id} className="hover:bg-slate-50/80 dark:hover:bg-[#242847]/80">
                      <td className="px-4 py-3 font-mono text-slate-700 dark:text-slate-200 tabular-nums whitespace-nowrap">
                        {b.posting_date}
                      </td>
                      <td className="px-4 py-3 font-mono font-semibold text-[#0F2544] dark:text-violet-300 whitespace-nowrap">
                        {b.batch_number}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900 dark:text-white">{b.description}</div>
                        {b.correction_reason && (
                          <div className="mt-0.5 text-[11px] font-medium text-red-700 dark:text-rose-300">
                            Alasan Koreksi: {b.correction_reason}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-[#0D9488] dark:text-teal-400 tabular-nums">
                        {formatRupiah(b.total_receipt)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-900 dark:text-white tabular-nums">
                        {formatRupiah(b.total_expense)}
                      </td>
                      <td className="px-4 py-3 font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                        {b.bookkeeping_status}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {lockedPeriod ? (
                          <span className="text-[11px] text-slate-400">Periode Terkunci</span>
                        ) : canReverse ? (
                          <button
                            type="button"
                            onClick={() => {
                              setReason('');
                              setReverseTarget(b);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-[#D97706] dark:text-amber-400 hover:bg-amber-100 dark:hover:bg-amber-500/20"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>Koreksi Pembalikan</span>
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400">-</span>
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

      <section className="rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6">
        <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
          Log Audit Aktivitas Pembukuan
        </h3>
        <div className="mt-4 divide-y divide-slate-100 dark:divide-[#272D4F] text-xs">
          {bookkeepingAudits.length === 0 ? (
            <p className="py-4 text-slate-500 dark:text-slate-400">Belum ada jejak audit pembukuan tercatat.</p>
          ) : (
            bookkeepingAudits.slice(0, 20).map((log) => (
              <div key={log.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div>
                  <span className="font-semibold text-[#0F2544] dark:text-violet-300">{log.action}</span> ·{' '}
                  <span className="text-slate-800 dark:text-slate-100">{log.summary}</span>
                </div>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {log.actor_email} · {formatDateTimeID(log.created_at)}
                </span>
              </div>
            ))
          )}
        </div>
      </section>

      {reverseTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={(e) => void handleConfirmReverse(e)}
            className="w-full max-w-md rounded-xl border border-slate-200 dark:border-[#2B3052] bg-white dark:bg-[#1D213B] p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#272D4F] pb-3">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Konfirmasi Jurnal Pembalikan
              </h3>
              <button
                type="button"
                onClick={() => setReverseTarget(null)}
                className="rounded-lg p-1 text-slate-400"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Sistem akan membuat entri pembalikan berpasangan untuk batch{' '}
              <strong className="font-mono">{reverseTarget.batch_number}</strong> pada seluruh buku terkait dan menjaga histori asli tetap utuh.
            </p>
            <label className="block text-xs text-slate-700 dark:text-slate-200">
              <span className="mb-1 block font-medium">Alasan Koreksi Wajib Diisi</span>
              <textarea
                rows={3}
                required
                minLength={5}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Contoh: Kesalahan pemilihan rekening bank/metode pada transaksi..."
                className="w-full rounded-lg border border-slate-200 dark:border-[#2B3052] px-3 py-2 text-xs"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReverseTarget(null)}
                className="rounded-lg border border-slate-200 dark:border-[#2B3052] px-4 py-2 text-xs font-medium"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#D97706] px-4 py-2 text-xs font-semibold text-white"
              >
                {busy ? 'Membalik...' : 'Buat Jurnal Pembalikan'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
