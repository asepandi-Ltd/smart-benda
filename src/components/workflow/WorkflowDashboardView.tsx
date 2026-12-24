import { useMemo } from 'react';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  Database,
  FileSpreadsheet,
  Printer,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { formatCompactRupiah, formatRupiah } from '../../lib/format.ts';
import { formatTanggalGarisMiring } from '../../lib/terbilang.ts';
import type { NavMenuId, Profile } from '../../types/smartbpp.ts';
import {
  BULAN_INDONESIA,
  type BkuTransaksiItem,
  type LraRekeningItem,
  type MasterKegiatanDpa,
} from '../../types/workflow.ts';

interface WorkflowDashboardViewProps {
  profile: Profile;
  fiscalYear: number;
  useLocal: boolean;
  masterKegiatan: MasterKegiatanDpa[];
  lraItems: LraRekeningItem[];
  bkuItems: BkuTransaksiItem[];
  onNavigate: (menu: NavMenuId) => void;
  onOpenKuitansi: (bkuId: string) => void;
  onExportExcel: () => Promise<void>;
  onClearLocalData?: () => void;
  onResetDemoData?: () => void;
}

export function WorkflowDashboardView({
  profile,
  fiscalYear,
  useLocal,
  masterKegiatan,
  lraItems,
  bkuItems,
  onNavigate,
  onOpenKuitansi,
  onExportExcel,
  onClearLocalData,
  onResetDemoData,
}: WorkflowDashboardViewProps) {
  const masterById = useMemo(
    () => new Map(masterKegiatan.map((m) => [m.id, m])),
    [masterKegiatan],
  );
  const lraById = useMemo(() => new Map(lraItems.map((l) => [l.id, l])), [lraItems]);

  const metrics = useMemo(() => {
    const totalPagu = lraItems.reduce((acc, l) => acc + l.pagu_anggaran, 0);
    const totalRealisasi = bkuItems.reduce((acc, b) => acc + b.anggaran_dicairkan, 0);
    const sisaAnggaran = totalPagu - totalRealisasi;
    const persenSerapan = totalPagu > 0 ? (totalRealisasi / totalPagu) * 100 : 0;

    let lsTotal = 0;
    let guTotal = 0;
    let upGuTotal = 0;
    for (const b of bkuItems) {
      if (b.jenis_pembayaran === 'LS') lsTotal += b.anggaran_dicairkan;
      else if (b.jenis_pembayaran === 'GU') guTotal += b.anggaran_dicairkan;
      else upGuTotal += b.anggaran_dicairkan;
    }

    return {
      totalPagu,
      totalRealisasi,
      sisaAnggaran,
      persenSerapan,
      lsTotal,
      guTotal,
      upGuTotal,
    };
  }, [lraItems, bkuItems]);

  const monthlyRealisasi = useMemo(() => {
    const map = new Map<string, number>();
    BULAN_INDONESIA.forEach((b) => map.set(b, 0));
    for (const item of bkuItems) {
      map.set(item.bulan_kegiatan, (map.get(item.bulan_kegiatan) ?? 0) + item.anggaran_dicairkan);
    }
    const values = BULAN_INDONESIA.map((bulan) => ({
      bulan,
      short: bulan.slice(0, 3),
      amount: map.get(bulan) ?? 0,
    }));
    const maxVal = Math.max(...values.map((v) => v.amount), 1);
    return { values, maxVal };
  }, [bkuItems]);

  const rekapPerKegiatan = useMemo(() => {
    return masterKegiatan.map((m) => {
      const subLra = lraItems.filter((l) => l.master_kegiatan_id === m.id);
      const pagu = subLra.reduce((acc, l) => acc + l.pagu_anggaran, 0);
      const realisasi = bkuItems
        .filter((b) => b.master_kegiatan_id === m.id)
        .reduce((acc, b) => acc + b.anggaran_dicairkan, 0);
      const pct = pagu > 0 ? (realisasi / pagu) * 100 : 0;
      return {
        master: m,
        subCount: subLra.length,
        pagu,
        realisasi,
        sisa: pagu - realisasi,
        pct,
      };
    });
  }, [masterKegiatan, lraItems, bkuItems]);

  const recentBku = useMemo(() => {
    return [...bkuItems].slice(-6).reverse();
  }, [bkuItems]);

  const steps = [
    {
      step: '01',
      title: 'Database Master',
      desc: 'Input Kode DPA Kegiatan, Nama Kegiatan, PPTK, NIP PPTK & Sumber Anggaran',
      countLabel: `${masterKegiatan.length} Kegiatan DPA`,
      menu: 'database-master' as NavMenuId,
      icon: Database,
      color: 'from-[#7C3AED] to-[#9333EA]',
    },
    {
      step: '02',
      title: 'Laporan Realisasi (LRA)',
      desc: 'Input Kode Rekening Kegiatan, Sub Kegiatan, Uraian & Pagu Anggaran',
      countLabel: `${lraItems.length} Sub Kegiatan`,
      menu: 'lra' as NavMenuId,
      icon: BarChart3,
      color: 'from-[#06B6D4] to-[#0284C7]',
    },
    {
      step: '03',
      title: 'Buku Kas Umum (BKU)',
      desc: 'Input Tgl & No LS SIPD, Bulan, Jenis (LS/GU/UP), SP2D & Pencairan',
      countLabel: `${bkuItems.length} Transaksi BKU`,
      menu: 'bku' as NavMenuId,
      icon: BookOpen,
      color: 'from-emerald-500 to-teal-600',
    },
    {
      step: '04',
      title: 'Cetak Kuitansi',
      desc: 'Hasilkan & cetak Kuitansi resmi otomatis per transaksi Sub Kegiatan',
      countLabel: `${bkuItems.length} Siap Cetak`,
      menu: 'kuitansi' as NavMenuId,
      icon: Printer,
      color: 'from-amber-500 to-orange-600',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Banner Sambutan & Aksi Cepat Data */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-[#2B3052] dark:bg-[#1D213B]">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Ringkasan Alur Realisasi &amp; Kuitansi — TA {fiscalYear}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Selamat bertugas, <strong>{profile.full_name}</strong> ({profile.bidang}). Ikuti 4
            langkah berurutan di bawah untuk mengelola anggaran hingga cetak Kuitansi.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void onExportExcel()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>Unduh Excel</span>
          </button>

          {useLocal && onResetDemoData && (
            <button
              type="button"
              onClick={onResetDemoData}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-[#2B3052] dark:bg-[#15182D] dark:text-slate-300"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Muat Contoh Data</span>
            </button>
          )}

          {useLocal && onClearLocalData && (
            <button
              type="button"
              onClick={onClearLocalData}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/70 px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-100 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Kosongkan Semua Data</span>
            </button>
          )}
        </div>
      </div>

      {/* 4 Kartu Alur Kerja Utama */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {steps.map((s) => {
          const Icon = s.icon;
          return (
            <button
              key={s.step}
              type="button"
              onClick={() => onNavigate(s.menu)}
              className="group flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 text-left shadow-xs transition-all hover:-translate-y-0.5 hover:border-violet-300 hover:shadow-md dark:border-[#2B3052] dark:bg-[#1D213B] dark:hover:border-violet-500/50"
            >
              <div>
                <div className="flex items-center justify-between">
                  <div
                    className={`flex h-10 w-10 items-center justify-center rounded-xl bg-linear-to-br ${s.color} text-white shadow-sm`}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  <span className="font-mono text-xs font-extrabold tracking-wider text-slate-400 dark:text-slate-500">
                    LANGKAH {s.step}
                  </span>
                </div>
                <h3 className="mt-3.5 font-display text-sm font-bold text-slate-900 group-hover:text-[#7C3AED] dark:text-white dark:group-hover:text-violet-300">
                  {s.title}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  {s.desc}
                </p>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs font-semibold text-[#7C3AED] dark:border-white/8 dark:text-violet-300">
                <span>{s.countLabel}</span>
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
              </div>
            </button>
          );
        })}
      </div>

      {/* KPI Utama Anggaran & Pencairan */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-[#2B3052] dark:bg-[#1D213B]">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Total Pagu Anggaran (LRA)
          </div>
          <div className="mt-2 font-display text-2xl font-bold text-slate-900 tabular-nums dark:text-white">
            {formatCompactRupiah(metrics.totalPagu)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
            {formatRupiah(metrics.totalPagu)}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-[#2B3052] dark:bg-[#1D213B]">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Total Anggaran Dicairkan (BKU)
          </div>
          <div className="mt-2 font-display text-2xl font-bold text-[#06B6D4] tabular-nums">
            {formatCompactRupiah(metrics.totalRealisasi)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
            {formatRupiah(metrics.totalRealisasi)}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-[#2B3052] dark:bg-[#1D213B]">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Sisa Saldo Anggaran
          </div>
          <div
            className={`mt-2 font-display text-2xl font-bold tabular-nums ${
              metrics.sisaAnggaran < 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {formatCompactRupiah(metrics.sisaAnggaran)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
            {formatRupiah(metrics.sisaAnggaran)}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-[#2B3052] dark:bg-[#1D213B]">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Persentase Realisasi LRA
          </div>
          <div className="mt-2 font-display text-2xl font-bold text-[#7C3AED] tabular-nums dark:text-violet-300">
            {metrics.persenSerapan.toFixed(2)}%
          </div>
          <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-[#252A4B]">
            <div
              className="h-full rounded-full bg-linear-to-r from-[#7C3AED] to-[#06B6D4]"
              style={{ width: `${Math.min(100, Math.max(0, metrics.persenSerapan))}%` }}
            />
          </div>
        </div>
      </div>

      {/* Grafik Realisasi Bulanan & Komposisi Jenis Pembayaran */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs lg:col-span-2 dark:border-[#2B3052] dark:bg-[#1D213B]">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Realisasi Pencairan BKU per Bulan Kegiatan
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Distribusi pencairan anggaran Januari s.d. Desember {fiscalYear}
              </p>
            </div>
          </div>

          <div className="mt-6 grid h-44 grid-cols-12 items-end gap-2 pt-4">
            {monthlyRealisasi.values.map((m) => {
              const heightPct =
                m.amount > 0 ? Math.max(10, (m.amount / monthlyRealisasi.maxVal) * 100) : 4;
              return (
                <div key={m.bulan} className="flex h-full flex-col items-center justify-end gap-2">
                  <div
                    title={`${m.bulan}: ${formatRupiah(m.amount)}`}
                    className={`w-full max-w-[26px] rounded-t-lg transition-all ${
                      m.amount > 0
                        ? 'bg-linear-to-t from-[#7C3AED] to-[#06B6D4]'
                        : 'bg-slate-100 dark:bg-[#252A4B]'
                    }`}
                    style={{ height: `${heightPct}%` }}
                  />
                  <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                    {m.short}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-[#2B3052] dark:bg-[#1D213B]">
          <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
            Rincian Jenis Pembayaran BKU
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Akumulasi berdasarkan mekanisme LS, GU, dan UP/GU
          </p>

          <div className="mt-5 space-y-4">
            {[
              { label: 'Pembayaran LS (Langsung)', val: metrics.lsTotal, bar: 'bg-[#7C3AED]' },
              { label: 'Pembayaran GU (Ganti Uang)', val: metrics.guTotal, bar: 'bg-[#06B6D4]' },
              { label: 'Pembayaran UP/GU', val: metrics.upGuTotal, bar: 'bg-emerald-500' },
            ].map((row) => {
              const share =
                metrics.totalRealisasi > 0 ? (row.val / metrics.totalRealisasi) * 100 : 0;
              return (
                <div key={row.label}>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700 dark:text-slate-200">
                      {row.label}
                    </span>
                    <span className="font-bold text-slate-900 tabular-nums dark:text-white">
                      {formatRupiah(row.val)}
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-[#252A4B]">
                    <div
                      className={`h-full rounded-full ${row.bar}`}
                      style={{ width: `${Math.min(100, share)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-6 border-t border-slate-100 pt-4 dark:border-white/10">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              Serapan per Kegiatan DPA ({rekapPerKegiatan.length})
            </div>
            <div className="mt-2.5 space-y-2.5">
              {rekapPerKegiatan.slice(0, 3).map((rk) => (
                <div
                  key={rk.master.id}
                  className="rounded-xl bg-slate-50 p-2.5 text-xs dark:bg-[#15182D]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-[#7C3AED] dark:text-violet-300">
                      {rk.master.kode_rekening_dpa} ({rk.master.tahap_dpa || 'DPA Murni'})
                    </span>
                    <span className="font-bold text-slate-800 tabular-nums dark:text-white">
                      {rk.pct.toFixed(1)}%
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                    PPTK: {rk.master.pptk_nama}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Transaksi BKU Terbaru -> Pintasan Cetak Kuitansi */}
      <div className="rounded-2xl border border-slate-200/80 bg-white shadow-xs dark:border-[#2B3052] dark:bg-[#1D213B]">
        <div className="flex items-center justify-between border-b border-slate-200/80 p-5 dark:border-[#2B3052]">
          <div>
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              Transaksi BKU Terbaru &amp; Pintasan Kuitansi
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Klik tombol Cetak Kuitansi untuk menerbitkan kuitansi transaksi sub kegiatan.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('bku')}
            className="text-xs font-semibold text-[#7C3AED] hover:underline dark:text-violet-300"
          >
            Lihat Semua BKU →
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50/80 text-[11px] font-semibold tracking-wider text-slate-500 uppercase dark:border-[#2B3052] dark:bg-[#171A30] dark:text-slate-400">
                <th className="px-4 py-3">No</th>
                <th className="px-4 py-3">Tanggal LS</th>
                <th className="px-4 py-3">No LS (SIPD)</th>
                <th className="px-4 py-3">Kode Sub Kegiatan &amp; Uraian</th>
                <th className="px-4 py-3 text-right">Anggaran Dicairkan</th>
                <th className="px-4 py-3 text-right">Kuitansi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 dark:divide-[#2B3052]">
              {recentBku.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400"
                  >
                    Belum ada transaksi BKU. Mulai dari Langkah 1 (Database Master) → LRA → BKU.
                  </td>
                </tr>
              ) : (
                recentBku.map((b) => {
                  const m = masterById.get(b.master_kegiatan_id);
                  const l = lraById.get(b.lra_item_id);
                  const sumber = l?.sumber_anggaran || m?.sumber_anggaran || '';
                  return (
                    <tr
                      key={b.id}
                      className="transition-colors hover:bg-slate-50/80 dark:hover:bg-white/4"
                    >
                      <td className="px-4 py-3 font-bold text-slate-700 tabular-nums dark:text-slate-200">
                        #{b.no_urut}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                        {formatTanggalGarisMiring(b.tanggal_ls)}
                      </td>
                      <td className="max-w-xs truncate px-4 py-3 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                        {b.no_ls_sipd}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-mono text-[11px] font-semibold text-[#7C3AED] dark:text-violet-300">
                          {b.kode_rekening_dpa}
                          {sumber ? `_${sumber}` : ''}.
                          {b.kode_rekening_sub_kegiatan}
                        </div>
                        <div className="font-medium text-slate-900 dark:text-white">
                          {b.uraian_sub_kegiatan}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-emerald-600 tabular-nums whitespace-nowrap dark:text-emerald-400">
                        {formatRupiah(b.anggaran_dicairkan)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onOpenKuitansi(b.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700"
                        >
                          <Printer className="h-3.5 w-3.5" />
                          <span>Cetak Kuitansi</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
