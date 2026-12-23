import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  FolderKanban,
  ShieldAlert,
} from 'lucide-react';
import { computeAdvanceRemaining, computeBookkeepingBalances } from '../lib/bookkeepingEngine.ts';
import {
  isDocumentVerified,
  isInProcessTransaction,
  isRealizedTransaction,
} from '../lib/budgetCalculations.ts';
import { formatCompactRupiah, formatDateTimeID, formatRupiah } from '../lib/format.ts';
import type {
  ActivityItem,
  AdvanceRecord,
  AuditLog,
  BankAccount,
  BookkeepingEntry,
  CashAccount,
  FiscalYear,
  FundReceipt,
  FundingSource,
  NavMenuId,
  Profile,
  ProgramItem,
  SpjDocument,
  SubActivityItem,
  TaxRecord,
  TransactionRecord,
} from '../types/smartbpp.ts';

interface DashboardViewProps {
  profile: Profile;
  activeFiscalYear: FiscalYear | null;
  fundingSources: FundingSource[];
  programs: ProgramItem[];
  activities: ActivityItem[];
  subActivities: SubActivityItem[];
  profiles: Profile[];
  fundReceipts: FundReceipt[];
  transactions: TransactionRecord[];
  documents: SpjDocument[];
  taxRecords: TaxRecord[];
  auditLogs: AuditLog[];
  bankAccounts?: BankAccount[];
  cashAccounts?: CashAccount[];
  bookkeepingEntries?: BookkeepingEntry[];
  advanceRecords?: AdvanceRecord[];
  onNavigate: (menu: NavMenuId) => void;
}

const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Ags',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

function buildSmoothSvgPath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const cx = (p0.x + p1.x) / 2;
    d += ` C ${cx.toFixed(1)} ${p0.y.toFixed(1)}, ${cx.toFixed(1)} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

function MiniSparkline({
  values,
  strokeColor,
  gradientId,
}: {
  values: number[];
  strokeColor: string;
  gradientId: string;
}) {
  const safeVals = values.length >= 2 ? values : [0, 0, 0, 0, 0, 0];
  const max = Math.max(...safeVals, 1);
  const min = Math.min(...safeVals, 0);
  const span = Math.max(max - min, 1);
  const w = 130;
  const h = 44;

  const pts = safeVals.map((v, idx) => ({
    x: (idx / Math.max(safeVals.length - 1, 1)) * (w - 4) + 2,
    y: h - 6 - ((v - min) / span) * (h - 14),
  }));

  const linePath = buildSmoothSvgPath(pts);
  const areaPath = `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${h} L ${pts[0].x.toFixed(1)} ${h} Z`;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-11 w-32 shrink-0 overflow-visible" aria-hidden="true">
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
          <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradientId})`} />
      <path d={linePath} fill="none" stroke={strokeColor} strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

function DonutChart({
  segments,
  centerTitle,
  centerValue,
}: {
  segments: { label: string; value: number; color: string }[];
  centerTitle: string;
  centerValue: string;
}) {
  const total = segments.reduce((sum, s) => sum + Math.max(0, s.value), 0);
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  let accumulated = 0;

  return (
    <div className="relative mx-auto flex h-36 w-36 items-center justify-center shrink-0">
      <svg viewBox="0 0 120 120" className="h-36 w-36 -rotate-90">
        <circle
          cx="60"
          cy="60"
          r={radius}
          fill="none"
          className="stroke-slate-100 dark:stroke-[#262B4D]"
          strokeWidth="14"
        />
        {total > 0 &&
          segments.map((seg) => {
            const val = Math.max(0, seg.value);
            if (val <= 0) return null;
            const dash = (val / total) * circumference;
            const offset = -accumulated;
            accumulated += dash;
            return (
              <circle
                key={seg.label}
                cx="60"
                cy="60"
                r={radius}
                fill="none"
                stroke={seg.color}
                strokeWidth="14"
                strokeDasharray={`${dash} ${circumference}`}
                strokeDashoffset={offset}
                strokeLinecap="butt"
              />
            );
          })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-3">
        <span className="text-[11px] font-medium text-slate-400 dark:text-slate-400">
          {centerTitle}
        </span>
        <span className="mt-0.5 font-mono text-sm font-bold text-slate-900 dark:text-white tabular-nums">
          {centerValue}
        </span>
      </div>
    </div>
  );
}

export function DashboardView({
  profile,
  activeFiscalYear,
  fundingSources,
  programs,
  activities,
  subActivities,
  profiles,
  fundReceipts,
  transactions,
  documents,
  taxRecords,
  auditLogs,
  bankAccounts = [],
  cashAccounts = [],
  bookkeepingEntries = [],
  advanceRecords = [],
  onNavigate,
}: DashboardViewProps) {
  const isBpp = profile.role === 'BPP';
  const [hoveredMonthIdx, setHoveredMonthIdx] = useState<number | null>(null);
  const [selectedBarIdx, setSelectedBarIdx] = useState<number | null>(null);
  const [selectedFundingSourceId, setSelectedFundingSourceId] = useState<string>('all');

  const scopedData = useMemo(() => {
    const matchesSource = (fsId: string | null | undefined) =>
      selectedFundingSourceId === 'all' || fsId === selectedFundingSourceId;

    const activePrograms = activeFiscalYear
      ? programs.filter((p) => p.fiscal_year_id === activeFiscalYear.id)
      : programs;
    const activeProgramIds = new Set(activePrograms.map((p) => p.id));

    const activeActivities = activities.filter((a) => activeProgramIds.has(a.program_id));
    const activeActivityIds = new Set(activeActivities.map((a) => a.id));

    const activeSubActivitiesAllSources = subActivities.filter(
      (s) => activeActivityIds.has(s.activity_id) && s.is_active,
    );
    const activeSubActivities = activeSubActivitiesAllSources.filter((s) =>
      matchesSource(s.funding_source_id),
    );
    const activeSubIds = new Set(activeSubActivities.map((s) => s.id));

    const totalPagu = activeSubActivities.reduce((sum, s) => sum + Number(s.pagu_anggaran || 0), 0);

    const activeTransactions = transactions.filter(
      (t) =>
        (!activeFiscalYear || t.fiscal_year_id === activeFiscalYear.id) &&
        matchesSource(t.funding_source_id) &&
        (isRealizedTransaction(t.status) || isInProcessTransaction(t.status)),
    );
    const activeTxById = new Map(transactions.map((t) => [t.id, t]));
    const activeTxIds = new Set(activeTransactions.map((t) => t.id));

    const realizedTransactions = activeTransactions.filter((t) => isRealizedTransaction(t.status));

    const realisasiUpGu = realizedTransactions
      .filter((t) => t.mechanism === 'UP/GU')
      .reduce((acc, t) => acc + Number(t.gross_amount || 0), 0);

    const realisasiTu = realizedTransactions
      .filter((t) => t.mechanism === 'TU')
      .reduce((acc, t) => acc + Number(t.gross_amount || 0), 0);

    const realisasiLs = realizedTransactions
      .filter((t) => t.mechanism === 'LS')
      .reduce((acc, t) => acc + Number(t.gross_amount || 0), 0);

    const totalRealisasi = realisasiUpGu + realisasiTu + realisasiLs;

    const activeReceipts = fundReceipts.filter(
      (r) =>
        r.status === 'TERCATAT' &&
        (!activeFiscalYear || r.fiscal_year_id === activeFiscalYear.id) &&
        matchesSource(r.funding_source_id),
    );
    const totalFundsReceived = activeReceipts.reduce((acc, r) => acc + Number(r.amount || 0), 0);

    const nonLsPostedOrVerified = activeTransactions.filter(
      (t) =>
        t.mechanism !== 'LS' &&
        (t.status === 'TERVERIFIKASI' || isRealizedTransaction(t.status)),
    );

    const cashOut = nonLsPostedOrVerified
      .filter((t) => t.payment_method === 'Kas Tunai')
      .reduce((acc, t) => acc + Number(t.net_amount || 0), 0);

    const bankOut = nonLsPostedOrVerified
      .filter((t) => t.payment_method === 'Transfer Bank')
      .reduce((acc, t) => acc + Number(t.net_amount || 0), 0);

    const scopedLedgerEntries =
      selectedFundingSourceId === 'all'
        ? bookkeepingEntries
        : bookkeepingEntries.filter((e) => e.funding_source_id === selectedFundingSourceId);

    const hasLedgerData = scopedLedgerEntries.length > 0;
    const ledgerSummary = computeBookkeepingBalances({
      entries: scopedLedgerEntries,
      bankAccounts,
      cashAccounts,
      fiscalYearId: activeFiscalYear?.id,
    });

    const saldoBank = hasLedgerData
      ? ledgerSummary.bankBalance
      : Math.max(0, totalFundsReceived - bankOut - cashOut);
    const saldoKasTunai = hasLedgerData ? ledgerSummary.cashBalance : 0;

    const panjarBelumSelesai = advanceRecords
      .filter(
        (a) =>
          (!activeFiscalYear || a.fiscal_year_id === activeFiscalYear.id) &&
          matchesSource(a.funding_source_id),
      )
      .reduce((acc, a) => acc + computeAdvanceRemaining(a), 0);

    const unremittedTaxRecords = taxRecords
      .filter((tr) => {
        if (tr.status !== 'BELUM_DISETOR') return false;
        const tx = activeTxById.get(tr.transaction_id);
        if (activeFiscalYear) {
          if (tr.fiscal_year_id && tr.fiscal_year_id !== activeFiscalYear.id) return false;
          if (!tr.fiscal_year_id && tx && tx.fiscal_year_id !== activeFiscalYear.id) return false;
          if (!tr.fiscal_year_id && !tx) return false;
        }
        if (tx && (tx.status === 'DIBATALKAN' || tx.mechanism === 'LS')) return false;
        if (selectedFundingSourceId !== 'all') {
          if (!tx || tx.funding_source_id !== selectedFundingSourceId) return false;
        }
        return true;
      })
      .reduce((acc, tr) => acc + Number(tr.tax_amount || 0), 0);

    const txIdsWithTaxRecords = new Set(taxRecords.map((tr) => tr.transaction_id));
    const unrecordedTxTax = activeTransactions
      .filter(
        (t) => t.mechanism !== 'LS' && t.tax_amount > 0 && !txIdsWithTaxRecords.has(t.id),
      )
      .reduce((acc, t) => acc + Number(t.tax_amount || 0), 0);

    const pajakBelumDisetor = unremittedTaxRecords + unrecordedTxTax;
    const spjBelumLengkap = documents.filter((d) => {
      if (isDocumentVerified(d.verification_status)) return false;
      if (d.transaction_id && activeTxIds.has(d.transaction_id)) return true;
      if (!d.transaction_id && activeSubIds.has(d.sub_activity_id)) return true;
      return !activeFiscalYear && selectedFundingSourceId === 'all';
    }).length;

    // Seri bulanan Jan–Des berdasarkan data riil transaksi & penerimaan SP2D
    const monthlySeries = MONTH_SHORT.map((label, idx) => {
      const m = idx + 1;
      const monthTx = realizedTransactions.filter((t) => {
        const parts = (t.tx_date || '').split('-');
        return Number(parts[1]) === m;
      });
      const upGuTu = monthTx
        .filter((t) => t.mechanism !== 'LS')
        .reduce((acc, t) => acc + Number(t.gross_amount || 0), 0);
      const ls = monthTx
        .filter((t) => t.mechanism === 'LS')
        .reduce((acc, t) => acc + Number(t.gross_amount || 0), 0);
      const receipts = activeReceipts
        .filter((r) => Number((r.receipt_date || '').split('-')[1]) === m)
        .reduce((acc, r) => acc + Number(r.amount || 0), 0);

      return {
        label,
        upGuTu,
        ls,
        totalTx: upGuTu + ls,
        receipts,
      };
    });

    const bySource = fundingSources
      .map((fs) => {
        const pagu = activeSubActivities
          .filter((s) => s.funding_source_id === fs.id)
          .reduce((acc, s) => acc + Number(s.pagu_anggaran || 0), 0);
        const fsTx = realizedTransactions.filter((t) => t.funding_source_id === fs.id);
        const upGu = fsTx
          .filter((t) => t.mechanism === 'UP/GU')
          .reduce((acc, t) => acc + Number(t.gross_amount || 0), 0);
        const tu = fsTx
          .filter((t) => t.mechanism === 'TU')
          .reduce((acc, t) => acc + Number(t.gross_amount || 0), 0);
        const ls = fsTx
          .filter((t) => t.mechanism === 'LS')
          .reduce((acc, t) => acc + Number(t.gross_amount || 0), 0);

        return {
          id: fs.id,
          code: fs.code,
          name: fs.name,
          category: fs.category,
          pagu,
          realisasiUpGu: upGu,
          realisasiTu: tu,
          realisasiLs: ls,
          totalRealisasi: upGu + tu + ls,
        };
      })
      .filter((row) => row.pagu > 0 || row.totalRealisasi > 0);

    const subRankings = activeSubActivities
      .map((sub) => {
        const realized = realizedTransactions
          .filter((t) => t.sub_activity_id === sub.id)
          .reduce((acc, t) => acc + Number(t.gross_amount || 0), 0);
        const pct = sub.pagu_anggaran > 0 ? Math.min(100, (realized / sub.pagu_anggaran) * 100) : 0;
        return {
          sub,
          realized,
          pct,
        };
      })
      .sort((a, b) => b.sub.pagu_anggaran - a.sub.pagu_anggaran);

    return {
      activePrograms,
      activeActivities,
      activeSubActivities,
      totalPagu,
      realisasiUpGu,
      realisasiTu,
      realisasiLs,
      totalRealisasi,
      totalFundsReceived,
      saldoBank,
      saldoKasTunai,
      panjarBelumSelesai,
      pajakBelumDisetor,
      spjBelumLengkap,
      monthlySeries,
      bySource,
      subRankings,
    };
  }, [
    activeFiscalYear,
    programs,
    activities,
    subActivities,
    fundingSources,
    fundReceipts,
    transactions,
    documents,
    taxRecords,
    bankAccounts,
    cashAccounts,
    bookkeepingEntries,
    advanceRecords,
    selectedFundingSourceId,
  ]);

  const sourceMap = useMemo(
    () => new Map(fundingSources.map((fs) => [fs.id, fs])),
    [fundingSources],
  );
  const activityMap = useMemo(() => new Map(activities.map((a) => [a.id, a])), [activities]);
  const profileMap = useMemo(() => new Map(profiles.map((p) => [p.id, p])), [profiles]);

  const serapanPct =
    scopedData.totalPagu > 0 ? (scopedData.totalRealisasi / scopedData.totalPagu) * 100 : 0;
  const upGuTuPct =
    scopedData.totalPagu > 0
      ? ((scopedData.realisasiUpGu + scopedData.realisasiTu) / scopedData.totalPagu) * 100
      : 0;

  // Titik untuk grafik gelombang arus kas bulanan ("Site traffic" style)
  const waveData = useMemo(() => {
    const w = 520;
    const h = 165;
    const maxVal = Math.max(
      ...scopedData.monthlySeries.map((m) => Math.max(m.upGuTu, m.ls, m.receipts)),
      1,
    );
    const padY = 18;
    const usableH = h - padY * 2;
    const stepX = w / Math.max(scopedData.monthlySeries.length - 1, 1);

    const seriesKas = scopedData.monthlySeries.map((m, idx) => ({
      x: idx * stepX,
      y: h - padY - (m.upGuTu / maxVal) * usableH,
      value: m.upGuTu,
      label: m.label,
    }));

    const seriesLs = scopedData.monthlySeries.map((m, idx) => ({
      x: idx * stepX,
      y: h - padY - (m.ls / maxVal) * usableH,
      value: m.ls,
      label: m.label,
    }));

    const kasPath = buildSmoothSvgPath(seriesKas);
    const lsPath = buildSmoothSvgPath(seriesLs);
    const kasArea = `${kasPath} L ${w} ${h} L 0 ${h} Z`;

    const defaultPeakIdx = scopedData.monthlySeries.reduce(
      (bestIdx, cur, idx, arr) =>
        cur.totalTx >= arr[bestIdx].totalTx ? idx : bestIdx,
      0,
    );

    return {
      w,
      h,
      seriesKas,
      seriesLs,
      kasPath,
      lsPath,
      kasArea,
      activeIdx: hoveredMonthIdx ?? defaultPeakIdx,
    };
  }, [scopedData.monthlySeries, hoveredMonthIdx]);

  const barChartData = useMemo(() => {
    const maxMonth = Math.max(...scopedData.monthlySeries.map((m) => m.totalTx), 1);
    const peakIdx = scopedData.monthlySeries.reduce(
      (bestIdx, cur, idx, arr) => (cur.totalTx >= arr[bestIdx].totalTx ? idx : bestIdx),
      0,
    );
    return {
      maxMonth,
      activeIdx: selectedBarIdx ?? peakIdx,
    };
  }, [scopedData.monthlySeries, selectedBarIdx]);

  const liquidityTotal =
    scopedData.saldoBank +
    scopedData.saldoKasTunai +
    scopedData.panjarBelumSelesai +
    scopedData.pajakBelumDisetor;

  const liquiditySegments = [
    { label: 'Bank BPP', value: scopedData.saldoBank, color: '#F97316' },
    { label: 'Kas Tunai', value: scopedData.saldoKasTunai, color: '#EF4444' },
    {
      label: 'Panjar & Pajak',
      value: scopedData.panjarBelumSelesai + scopedData.pajakBelumDisetor,
      color: '#7C3AED',
    },
  ];

  const mechanismSegments = [
    { label: 'UP / GU', value: scopedData.realisasiUpGu, color: '#F97316' },
    { label: 'TU', value: scopedData.realisasiTu, color: '#0EA5E9' },
    { label: 'LS Non-Kas', value: scopedData.realisasiLs, color: '#7C3AED' },
    {
      label: 'Sisa Pagu',
      value: Math.max(0, scopedData.totalPagu - scopedData.totalRealisasi),
      color: '#EF4444',
    },
  ];

  const totalRealisasiDivisor = Math.max(
    scopedData.realisasiUpGu + scopedData.realisasiTu + scopedData.realisasiLs,
    1,
  );

  const cardClass =
    'rounded-2xl border border-slate-200/90 bg-white p-5 transition-colors duration-200 dark:border-[#2B3052] dark:bg-[#1D213B]';

  return (
    <div className="space-y-6">
      {!activeFiscalYear && (
        <div className="flex flex-col justify-between gap-4 rounded-2xl border border-amber-300/70 bg-amber-50/80 p-5 sm:flex-row sm:items-center dark:border-amber-500/30 dark:bg-amber-500/10">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#D97706]" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Belum Ada Tahun Anggaran Aktif
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                {isBpp
                  ? 'Buat dan aktifkan Tahun Anggaran terlebih dahulu pada menu Pengaturan agar penyusunan Program, Kegiatan, dan Subkegiatan dapat berjalan.'
                  : 'Hubungi BPP untuk membuat dan mengaktifkan Tahun Anggaran pada sistem.'}
              </p>
            </div>
          </div>
          {isBpp && (
            <button
              type="button"
              onClick={() => onNavigate('pengaturan')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#D97706] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-amber-700 whitespace-nowrap shrink-0"
            >
              <span>Atur Tahun Anggaran</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {fundingSources.length > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white px-5 py-3 dark:border-[#2B3052] dark:bg-[#1D213B]">
          <div className="text-xs font-medium text-slate-600 dark:text-slate-300">
            Menampilkan ringkasan{' '}
            <strong className="text-slate-900 dark:text-white">
              {activeFiscalYear ? `TA ${activeFiscalYear.year}` : 'Seluruh Tahun'}
            </strong>{' '}
            ·{' '}
            <strong className="text-slate-900 dark:text-white">
              {selectedFundingSourceId === 'all'
                ? 'Semua Sumber Dana'
                : fundingSources.find((f) => f.id === selectedFundingSourceId)?.name ?? 'Sumber Dana'}
            </strong>
          </div>
          <select
            aria-label="Filter Sumber Dana Dashboard"
            value={selectedFundingSourceId}
            onChange={(e) => setSelectedFundingSourceId(e.target.value)}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800 outline-hidden focus:border-[#7C3AED] dark:border-[#2B3052] dark:bg-[#252A4B] dark:text-slate-100"
          >
            <option value="all">Semua Sumber Dana</option>
            {fundingSources.map((fs) => (
              <option key={fs.id} value={fs.id}>
                {fs.code} · {fs.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* BENTO GRID UTAMA BERGAYA DARK/LIGHT ANALYTICS */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* KOLOM KIRI (9 KOLOM): 3 SPARKLINE KPI + CHART UTAMA */}
        <div className="space-y-5 xl:col-span-9">
          {/* BARIS 1: 3 KARTU KPI SPARKLINE */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {/* Kartu 1: Total Pagu Anggaran */}
            <div className={cardClass}>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-300">
                  Total Pagu Anggaran
                </span>
                <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:bg-[#252A4B] dark:text-slate-300">
                  {activeFiscalYear ? `TA ${activeFiscalYear.year}` : 'Aktif'}
                </span>
              </div>
              <div className="mt-3 flex items-end justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-mono text-2xl font-bold tracking-tight text-slate-900 dark:text-white tabular-nums truncate">
                    {formatCompactRupiah(scopedData.totalPagu)}
                  </div>
                  <div className="mt-1.5 flex items-center gap-1 text-xs font-semibold text-orange-500 tabular-nums">
                    <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                    <span>{scopedData.activeSubActivities.length} subkegiatan</span>
                  </div>
                </div>
                <MiniSparkline
                  values={scopedData.bySource.map((s) => s.pagu)}
                  strokeColor="#F97316"
                  gradientId="spark-pagu"
                />
              </div>
            </div>

            {/* Kartu 2: Realisasi Kas BPP (UP/GU & TU) */}
            <div className={cardClass}>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-300">
                  Realisasi UP/GU &amp; TU
                </span>
                <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:bg-[#252A4B] dark:text-slate-300">
                  Kas BPP
                </span>
              </div>
              <div className="mt-3 flex items-end justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-mono text-2xl font-bold tracking-tight text-slate-900 dark:text-white tabular-nums truncate">
                    {formatCompactRupiah(scopedData.realisasiUpGu + scopedData.realisasiTu)}
                  </div>
                  <div className="mt-1.5 flex items-center gap-1 text-xs font-semibold text-rose-500 tabular-nums">
                    <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                    <span>+{upGuTuPct.toFixed(1)}% pagu</span>
                  </div>
                </div>
                <MiniSparkline
                  values={scopedData.monthlySeries.slice(0, 8).map((m) => m.upGuTu)}
                  strokeColor="#EF4444"
                  gradientId="spark-upgu"
                />
              </div>
            </div>

            {/* Kartu 3: Total Realisasi & LS Non-Kas */}
            <div className={cardClass}>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-300">
                  Total Serapan Anggaran
                </span>
                <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:bg-[#252A4B] dark:text-slate-300">
                  UP/GU/TU/LS
                </span>
              </div>
              <div className="mt-3 flex items-end justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-mono text-2xl font-bold tracking-tight text-slate-900 dark:text-white tabular-nums truncate">
                    {formatCompactRupiah(scopedData.totalRealisasi)}
                  </div>
                  <div className="mt-1.5 flex items-center gap-1 text-xs font-semibold text-sky-500 tabular-nums">
                    {serapanPct > 0 ? (
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <ArrowDownRight className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span>{serapanPct.toFixed(1)}% terserap</span>
                  </div>
                </div>
                <MiniSparkline
                  values={scopedData.monthlySeries.slice(0, 8).map((m) => m.totalTx)}
                  strokeColor="#0EA5E9"
                  gradientId="spark-total"
                />
              </div>
            </div>
          </div>

          {/* BARIS 2: POSISI KAS REAL-TIME + GRAFIK GELOMBANG ARUS REALISASI */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Real-time Positions Card */}
            <div className={`${cardClass} lg:col-span-5`}>
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                  Posisi Kas &amp; Kewajiban
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate(isBpp ? 'pembukuan' : 'agenda-kerja')}
                  className="text-[11px] font-semibold text-[#7C3AED] hover:underline dark:text-violet-300"
                >
                  Detail →
                </button>
              </div>

              <div className="mt-4 space-y-3.5">
                {[
                  {
                    label: 'Dana Diterima SP2D',
                    val: isBpp ? scopedData.totalFundsReceived : 0,
                    display: isBpp ? formatCompactRupiah(scopedData.totalFundsReceived) : 'BPP',
                    refLabel: 'UP/GU/TU',
                    pct: scopedData.totalPagu > 0 ? Math.min(100, (scopedData.totalFundsReceived / scopedData.totalPagu) * 100) : 0,
                  },
                  {
                    label: 'Saldo Bank BPP',
                    val: isBpp ? scopedData.saldoBank : 0,
                    display: isBpp ? formatCompactRupiah(scopedData.saldoBank) : 'BPP',
                    refLabel: 'Giro',
                    pct: scopedData.totalFundsReceived > 0 ? Math.min(100, (scopedData.saldoBank / scopedData.totalFundsReceived) * 100) : 0,
                  },
                  {
                    label: 'Saldo Kas Tunai',
                    val: isBpp ? scopedData.saldoKasTunai : 0,
                    display: isBpp ? formatCompactRupiah(scopedData.saldoKasTunai) : 'BPP',
                    refLabel: 'Brankas',
                    pct: scopedData.totalFundsReceived > 0 ? Math.min(100, (scopedData.saldoKasTunai / scopedData.totalFundsReceived) * 100) : 0,
                  },
                  {
                    label: 'Panjar & Pajak Terutang',
                    val: scopedData.panjarBelumSelesai + scopedData.pajakBelumDisetor,
                    display: formatCompactRupiah(
                      scopedData.panjarBelumSelesai + scopedData.pajakBelumDisetor,
                    ),
                    refLabel: `${scopedData.spjBelumLengkap} SPJ`,
                    pct: Math.min(
                      100,
                      scopedData.totalRealisasi > 0
                        ? ((scopedData.panjarBelumSelesai + scopedData.pajakBelumDisetor) /
                            scopedData.totalRealisasi) *
                            100
                        : 0,
                    ),
                  },
                ].map((row) => (
                  <div key={row.label} className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <span className="text-slate-600 dark:text-slate-300 truncate">{row.label}</span>
                      <div className="flex items-baseline gap-2.5 shrink-0">
                        <span className="font-mono text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                          {row.display}
                        </span>
                        <span className="w-14 text-right text-[10px] text-slate-400 tabular-nums">
                          {row.refLabel}
                        </span>
                      </div>
                    </div>
                    <div className="h-1 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-[#272D4F]">
                      <div
                        className="h-full rounded-full bg-[#7C3AED] transition-all duration-300"
                        style={{ width: `${Math.max(row.val > 0 ? 8 : 0, row.pct)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Dual-Curve Wave Chart: Arus Realisasi Bulanan */}
            <div className={`${cardClass} lg:col-span-7`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                  Tren Realisasi Belanja Bulanan
                </h2>
                <div className="flex items-center gap-4 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-[#7C3AED]" />
                    UP/GU/TU
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-[#0EA5E9]" />
                    LS Non-Kas
                  </span>
                </div>
              </div>

              <div className="relative mt-4">
                <svg viewBox={`0 0 ${waveData.w} ${waveData.h}`} className="h-44 w-full overflow-visible">
                  <defs>
                    <linearGradient id="wave-kas-grad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#7C3AED" stopOpacity="0.28" />
                      <stop offset="100%" stopColor="#7C3AED" stopOpacity="0.0" />
                    </linearGradient>
                  </defs>

                  {[0.25, 0.5, 0.75, 1].map((frac) => (
                    <line
                      key={frac}
                      x1="0"
                      y1={waveData.h * frac - 14}
                      x2={waveData.w}
                      y2={waveData.h * frac - 14}
                      className="stroke-slate-100 dark:stroke-[#272D4F]"
                      strokeWidth="1"
                    />
                  ))}

                  <path d={waveData.kasArea} fill="url(#wave-kas-grad)" />
                  <path
                    d={waveData.lsPath}
                    fill="none"
                    stroke="#0EA5E9"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                  />
                  <path
                    d={waveData.kasPath}
                    fill="none"
                    stroke="#7C3AED"
                    strokeWidth="2.8"
                    strokeLinecap="round"
                  />

                  {waveData.seriesKas.map((pt, idx) => {
                    const active = idx === waveData.activeIdx;
                    return (
                      <g
                        key={pt.label}
                        className="cursor-pointer"
                        onMouseEnter={() => setHoveredMonthIdx(idx)}
                        onMouseLeave={() => setHoveredMonthIdx(null)}
                      >
                        <rect
                          x={pt.x - 18}
                          y={0}
                          width={36}
                          height={waveData.h}
                          fill="transparent"
                        />
                        {active && (
                          <>
                            <line
                              x1={pt.x}
                              y1={10}
                              x2={pt.x}
                              y2={waveData.h - 14}
                              stroke="#7C3AED"
                              strokeDasharray="3 3"
                              strokeOpacity="0.45"
                            />
                            <circle
                              cx={pt.x}
                              cy={pt.y}
                              r="4.5"
                              fill="#0EA5E9"
                              stroke="#FFFFFF"
                              strokeWidth="2"
                            />
                          </>
                        )}
                      </g>
                    );
                  })}
                </svg>

                {/* Tooltip Bulan Terpilih */}
                <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400">
                  {MONTH_SHORT.map((m, idx) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setHoveredMonthIdx(idx)}
                      className={`px-1 transition-colors ${
                        waveData.activeIdx === idx
                          ? 'font-bold text-[#7C3AED] dark:text-violet-300'
                          : 'hover:text-slate-600 dark:hover:text-slate-200'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>

                <div className="mt-2.5 flex items-center justify-between rounded-xl bg-slate-50 px-3 py-1.5 text-[11px] dark:bg-[#15182E]">
                  <span className="font-medium text-slate-600 dark:text-slate-300">
                    {MONTH_SHORT[waveData.activeIdx]} {activeFiscalYear?.year ?? ''}
                  </span>
                  <div className="flex items-center gap-3 font-mono tabular-nums">
                    <span className="font-semibold text-[#7C3AED] dark:text-violet-300">
                      Kas BPP: {formatCompactRupiah(scopedData.monthlySeries[waveData.activeIdx]?.upGuTu ?? 0)}
                    </span>
                    <span className="font-semibold text-[#0EA5E9]">
                      LS: {formatCompactRupiah(scopedData.monthlySeries[waveData.activeIdx]?.ls ?? 0)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* BARIS 3: KOMPOSISI MEKANISME DONUT + GRAFIK BATANG VIOLET */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Komposisi Mekanisme Belanja */}
            <div className={`${cardClass} lg:col-span-5`}>
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                  Komposisi Realisasi
                </h2>
                <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:bg-[#252A4B] dark:text-slate-300">
                  Per Mekanisme
                </span>
              </div>

              <div className="mt-5 flex flex-col items-center gap-5 sm:flex-row">
                <DonutChart
                  segments={mechanismSegments}
                  centerTitle="Total"
                  centerValue={formatCompactRupiah(scopedData.totalRealisasi)}
                />
                <div className="w-full space-y-2 text-xs">
                  {mechanismSegments.map((seg) => {
                    const pct =
                      seg.label === 'Sisa Pagu'
                        ? Math.max(0, 100 - serapanPct)
                        : scopedData.totalRealisasi > 0
                          ? (seg.value / totalRealisasiDivisor) * 100
                          : 0;
                    return (
                      <div key={seg.label} className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300 truncate">
                          <span
                            className="h-2 w-2 rounded-full shrink-0"
                            style={{ backgroundColor: seg.color }}
                          />
                          <span className="truncate">{seg.label}</span>
                        </span>
                        <span className="font-mono text-[11px] font-semibold text-slate-900 dark:text-white tabular-nums shrink-0">
                          {formatCompactRupiah(seg.value)} / {pct.toFixed(0)}%
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Violet Rounded Column Bar Chart */}
            <div className={`${cardClass} lg:col-span-7`}>
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                  Akumulasi Transaksi per Bulan
                </h2>
                <div className="font-mono text-xs font-semibold text-[#7C3AED] dark:text-violet-300 tabular-nums">
                  {MONTH_SHORT[barChartData.activeIdx]} ·{' '}
                  {formatRupiah(scopedData.monthlySeries[barChartData.activeIdx]?.totalTx ?? 0)}
                </div>
              </div>

              <div className="mt-6 grid grid-cols-12 items-end gap-2 h-40 pt-4">
                {scopedData.monthlySeries.map((m, idx) => {
                  const pct = Math.max(
                    m.totalTx > 0 ? 12 : 4,
                    Math.round((m.totalTx / barChartData.maxMonth) * 100),
                  );
                  const active = idx === barChartData.activeIdx;
                  return (
                    <button
                      key={m.label}
                      type="button"
                      onClick={() => setSelectedBarIdx(idx)}
                      className="group flex h-full flex-col items-center justify-end gap-2 focus:outline-none"
                    >
                      <div className="relative flex h-28 w-full items-end justify-center rounded-t-lg bg-slate-100/70 dark:bg-[#242847]">
                        <div
                          className={`w-full rounded-t-lg transition-all duration-200 ${
                            active
                              ? 'bg-linear-to-t from-[#7C3AED] to-[#A855F7]'
                              : 'bg-[#7C3AED]/75 group-hover:bg-[#8B5CF6]'
                          }`}
                          style={{ height: `${pct}%` }}
                        />
                      </div>
                      <span
                        className={`text-[10px] font-medium ${
                          active
                            ? 'font-bold text-[#7C3AED] dark:text-violet-300'
                            : 'text-slate-400'
                        }`}
                      >
                        {m.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* KOLOM KANAN (3 KOLOM): KOMPOSISI LIKUIDITAS + PERINGKAT SUBKEGIATAN */}
        <div className="space-y-5 xl:col-span-3">
          {/* Kartu Donut Likuiditas */}
          <div className={cardClass}>
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Posisi Likuiditas BPP
              </h2>
              <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:bg-[#252A4B] dark:text-slate-300">
                Hari Ini
              </span>
            </div>

            <div className="mt-5">
              <DonutChart
                segments={liquiditySegments}
                centerTitle="Total"
                centerValue={isBpp ? formatCompactRupiah(liquidityTotal) : 'BPP'}
              />
            </div>

            <div className="mt-5 space-y-2.5 text-xs">
              {liquiditySegments.map((seg) => {
                const pct = liquidityTotal > 0 ? (seg.value / liquidityTotal) * 100 : 0;
                return (
                  <div key={seg.label} className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300 truncate">
                      <span
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: seg.color }}
                      />
                      <span className="truncate">{seg.label}</span>
                    </span>
                    <span className="font-mono text-[11px] font-semibold text-slate-900 dark:text-white tabular-nums shrink-0">
                      {isBpp ? `${formatCompactRupiah(seg.value)} / ${pct.toFixed(0)}%` : 'Terbatas'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Kartu Peringkat Subkegiatan ("Pages" crimson bars style) */}
          <div className={cardClass}>
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Serapan Subkegiatan
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('anggaran')}
                className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-200 dark:bg-[#252A4B] dark:text-slate-300 dark:hover:bg-[#2E345C]"
              >
                Kelola
              </button>
            </div>

            {scopedData.subRankings.length === 0 ? (
              <div className="mt-6 rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center dark:border-[#2B3052]">
                <FolderKanban className="mx-auto h-6 w-6 text-slate-400" />
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  Belum ada subkegiatan aktif pada tahun anggaran ini.
                </p>
              </div>
            ) : (
              <div className="mt-5 space-y-3.5">
                {scopedData.subRankings.slice(0, 7).map(({ sub, realized, pct }) => (
                  <div key={sub.id} className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <span className="font-medium text-slate-700 dark:text-slate-200 truncate">
                        {sub.name}
                      </span>
                      <span className="font-mono text-[11px] font-semibold text-slate-900 dark:text-white tabular-nums shrink-0">
                        {formatCompactRupiah(realized > 0 ? realized : sub.pagu_anggaran)}
                      </span>
                    </div>
                    <div className="h-1 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-[#272D4F]">
                      <div
                        className="h-full rounded-full bg-[#EF4444]"
                        style={{ width: `${Math.max(pct > 0 ? 8 : 4, pct)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* BAGIAN BAWAH: TABEL SUBKEGIATAN + AKTIVITAS TERBARU */}
      <section className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white xl:col-span-8 dark:border-[#2B3052] dark:bg-[#1D213B]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 px-6 py-4 dark:border-[#2B3052]">
            <div>
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                {isBpp ? 'Daftar Subkegiatan Bidang' : 'Subkegiatan Tanggung Jawab Anda'}
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {isBpp
                  ? 'Seluruh subkegiatan aktif pada tahun anggaran terpilih'
                  : 'Dibatasi sesuai penugasan PPTK'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('anggaran')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-[#2B3052] dark:bg-[#242847] dark:text-slate-200 dark:hover:bg-[#2E345C] whitespace-nowrap shrink-0"
            >
              <span>Buka Modul Anggaran</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {scopedData.activeSubActivities.length === 0 ? (
            <div className="px-6 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              Belum ada subkegiatan aktif untuk ditampilkan pada cakupan akses Anda.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200/80 bg-slate-50/80 text-xs font-semibold text-slate-600 dark:border-[#2B3052] dark:bg-[#171A30] dark:text-slate-300">
                    <th className="px-6 py-3">Kode</th>
                    <th className="px-4 py-3">Nama Subkegiatan</th>
                    <th className="px-4 py-3">Kegiatan Induk</th>
                    <th className="px-4 py-3">Sumber</th>
                    <th className="px-4 py-3">PPTK</th>
                    <th className="px-6 py-3 text-right">Pagu Anggaran</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#272D4F]">
                  {scopedData.activeSubActivities.map((sub) => {
                    const act = activityMap.get(sub.activity_id);
                    const fs = sourceMap.get(sub.funding_source_id);
                    const pptk = sub.pptk_id ? profileMap.get(sub.pptk_id) : undefined;
                    return (
                      <tr
                        key={sub.id}
                        className="transition-colors hover:bg-slate-50/80 dark:hover:bg-[#242847]/70"
                      >
                        <td className="px-6 py-3 font-mono text-xs font-medium text-[#7C3AED] dark:text-violet-300 tabular-nums whitespace-nowrap">
                          {sub.code}
                        </td>
                        <td className="px-4 py-3 text-xs font-medium text-slate-900 dark:text-white">
                          {sub.name}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                          {act ? `${act.code} · ${act.name}` : '-'}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {fs ? fs.code : '-'}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {pptk ? pptk.full_name : 'Belum ditunjuk'}
                        </td>
                        <td className="px-6 py-3 text-right font-mono text-xs font-semibold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                          {formatRupiah(sub.pagu_anggaran)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Aktivitas Terbaru */}
        <div className="rounded-2xl border border-slate-200/90 bg-white p-6 xl:col-span-4 dark:border-[#2B3052] dark:bg-[#1D213B]">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Aktivitas Terbaru
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Rekam jejak perubahan data
              </p>
            </div>
            <ShieldAlert className="h-4 w-4 text-slate-400" />
          </div>

          {auditLogs.length === 0 ? (
            <div className="mt-6 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-10 text-center dark:border-[#2B3052] dark:bg-[#171A30]">
              <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
                Belum ada aktivitas tercatat
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Perubahan master data, transaksi, pembukuan, dan dokumen otomatis dicatat di sini.
              </p>
            </div>
          ) : (
            <div className="mt-5 divide-y divide-slate-100 dark:divide-[#272D4F]">
              {auditLogs.slice(0, 6).map((log) => (
                <div key={log.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-medium text-slate-700 dark:text-slate-200 truncate">
                      {log.actor_email} · {log.actor_role}
                    </span>
                    <span className="font-mono text-[11px] tabular-nums shrink-0">
                      {formatDateTimeID(log.created_at)}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                    {log.summary}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
