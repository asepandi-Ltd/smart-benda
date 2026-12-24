import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  BookOpen,
  Calculator,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { formatRupiah } from '../../lib/format.ts';
import { formatTanggalGarisMiring } from '../../lib/terbilang.ts';
import {
  deleteBkuTransaksi,
  downloadWorkflowTemplateExcel,
  exportWorkflowToExcel,
  importBkuFromExcel,
  saveBkuTransaksi,
} from '../../services/workflowService.ts';
import type { Profile } from '../../types/smartbpp.ts';
import {
  BULAN_INDONESIA,
  type BkuTransaksiItem,
  type BulanKegiatan,
  type JenisPembayaranBku,
  type LraRekeningItem,
  type MasterKegiatanDpa,
} from '../../types/workflow.ts';

interface BkuViewProps {
  profile: Profile;
  fiscalYear: number;
  useLocal: boolean;
  preselectedMasterId?: string | null;
  preselectedLraId?: string | null;
  masterKegiatan: MasterKegiatanDpa[];
  lraItems: LraRekeningItem[];
  bkuItems: BkuTransaksiItem[];
  onDataChanged: () => Promise<void>;
  onNavigateToLra: () => void;
  onOpenKuitansi: (bkuId: string) => void;
}

function parseDigits(raw: string): number {
  const onlyDigits = raw.replace(/[^\d-]/g, '');
  if (!onlyDigits || onlyDigits === '-') return 0;
  return Number(onlyDigits);
}

function formatInputDigits(val: number): string {
  if (val === 0) return '0';
  if (!val) return '';
  return new Intl.NumberFormat('id-ID').format(val);
}

function monthFromIsoDate(iso: string): BulanKegiatan {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return BULAN_INDONESIA[new Date().getMonth()] ?? 'Januari';
  const idx = Math.max(0, Math.min(11, Number(m[2]) - 1));
  return BULAN_INDONESIA[idx];
}

export function BkuView({
  profile,
  fiscalYear,
  useLocal,
  preselectedMasterId,
  preselectedLraId,
  masterKegiatan,
  lraItems,
  bkuItems,
  onDataChanged,
  onNavigateToLra,
  onOpenKuitansi,
}: BkuViewProps) {
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [tanggalLs, setTanggalLs] = useState<string>(todayIso);
  const [noLsSipd, setNoLsSipd] = useState<string>('');
  const [bulanKegiatan, setBulanKegiatan] = useState<BulanKegiatan>(() =>
    monthFromIsoDate(todayIso),
  );
  const [jenisPembayaran, setJenisPembayaran] = useState<JenisPembayaranBku>('LS');
  const [noSp2d, setNoSp2d] = useState<string>('');
  const [masterKegiatanId, setMasterKegiatanId] = useState<string>(
    preselectedMasterId || masterKegiatan[0]?.id || '',
  );
  const [lraItemId, setLraItemId] = useState<string>(preselectedLraId || '');
  const [paguAnggaran, setPaguAnggaran] = useState<number>(0);
  const [paguManualOverride, setPaguManualOverride] = useState<boolean>(false);
  const [anggaranDicairkan, setAnggaranDicairkan] = useState<number>(0);
  const [saldoKodeRekening, setSaldoKodeRekening] = useState<number>(0);
  const [saldoManualOverride, setSaldoManualOverride] = useState<boolean>(false);

  const [search, setSearch] = useState('');
  const [filterBulan, setFilterBulan] = useState<string>('ALL');
  const [filterJenis, setFilterJenis] = useState<string>('ALL');
  const [submitting, setSubmitting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  const masterById = useMemo(
    () => new Map(masterKegiatan.map((m) => [m.id, m])),
    [masterKegiatan],
  );
  const lraById = useMemo(() => new Map(lraItems.map((l) => [l.id, l])), [lraItems]);

  const availableLraForMaster = useMemo(
    () => lraItems.filter((l) => l.master_kegiatan_id === masterKegiatanId),
    [lraItems, masterKegiatanId],
  );

  const selectedMaster = masterById.get(masterKegiatanId) ?? null;
  const selectedLra = lraById.get(lraItemId) ?? null;

  // Hitung realisasi sebelumnya pada kode rekening sub kegiatan terpilih (di luar transaksi yg sedang diedit)
  const previousRealisasiSubKegiatan = useMemo(() => {
    if (!lraItemId) return 0;
    return bkuItems
      .filter((b) => b.lra_item_id === lraItemId && b.id !== editingId)
      .reduce((acc, b) => acc + b.anggaran_dicairkan, 0);
  }, [bkuItems, lraItemId, editingId]);

  useEffect(() => {
    if (preselectedMasterId) {
      setMasterKegiatanId(preselectedMasterId);
    }
    if (preselectedLraId) {
      const target = lraById.get(preselectedLraId);
      if (target) {
        setMasterKegiatanId(target.master_kegiatan_id);
        setLraItemId(target.id);
        setPaguAnggaran(target.pagu_anggaran);
        setPaguManualOverride(false);
        setSaldoManualOverride(false);
      }
    }
  }, [preselectedMasterId, preselectedLraId, lraById]);

  // Saat master kegiatan berubah dan lraItemId tidak cocok, pilih sub kegiatan pertama otomatis
  useEffect(() => {
    if (!masterKegiatanId) {
      setLraItemId('');
      return;
    }
    const stillValid = availableLraForMaster.some((l) => l.id === lraItemId);
    if (!stillValid) {
      const first = availableLraForMaster[0];
      setLraItemId(first?.id ?? '');
      if (first && !editingId) {
        setPaguAnggaran(first.pagu_anggaran);
        setPaguManualOverride(false);
        setSaldoManualOverride(false);
      }
    }
  }, [masterKegiatanId, availableLraForMaster, lraItemId, editingId]);

  // Otomatis perbarui Pagu dari LRA jika belum dioverride manual
  useEffect(() => {
    if (selectedLra && !paguManualOverride && !editingId) {
      setPaguAnggaran(selectedLra.pagu_anggaran);
    }
  }, [selectedLra, paguManualOverride, editingId]);

  // Otomatis hitung Saldo Kode Rekening Terkait = Pagu - Realisasi Sebelumnya - Anggaran Dicairkan
  useEffect(() => {
    if (!saldoManualOverride) {
      const autoSaldo = paguAnggaran - previousRealisasiSubKegiatan - anggaranDicairkan;
      setSaldoKodeRekening(autoSaldo);
    }
  }, [paguAnggaran, previousRealisasiSubKegiatan, anggaranDicairkan, saldoManualOverride]);

  const handleRecalculateAuto = () => {
    const basePagu = selectedLra ? selectedLra.pagu_anggaran : paguAnggaran;
    setPaguAnggaran(basePagu);
    setPaguManualOverride(false);
    setSaldoKodeRekening(basePagu - previousRealisasiSubKegiatan - anggaranDicairkan);
    setSaldoManualOverride(false);
  };

  const resetForm = () => {
    setEditingId(null);
    setTanggalLs(todayIso);
    setNoLsSipd('');
    setBulanKegiatan(monthFromIsoDate(todayIso));
    setJenisPembayaran('LS');
    setNoSp2d('');
    setAnggaranDicairkan(0);
    setPaguManualOverride(false);
    setSaldoManualOverride(false);
    if (selectedLra) {
      setPaguAnggaran(selectedLra.pagu_anggaran);
    }
  };

  const handleEdit = (item: BkuTransaksiItem) => {
    setFeedback(null);
    setEditingId(item.id);
    setTanggalLs(item.tanggal_ls);
    setNoLsSipd(item.no_ls_sipd);
    setBulanKegiatan(item.bulan_kegiatan);
    setJenisPembayaran(item.jenis_pembayaran);
    setNoSp2d(item.no_sp2d);
    setMasterKegiatanId(item.master_kegiatan_id);
    setLraItemId(item.lra_item_id);
    setPaguAnggaran(item.pagu_anggaran);
    setPaguManualOverride(true);
    setAnggaranDicairkan(item.anggaran_dicairkan);
    setSaldoKodeRekening(item.saldo_kode_rekening);
    setSaldoManualOverride(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!selectedMaster || !selectedLra) {
      setFeedback({
        type: 'error',
        text: 'Pilih Kode Rekening DPA Kegiatan dan Kode Rekening Sub Kegiatan terlebih dahulu.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const saved = await saveBkuTransaksi(
        {
          id: editingId ?? undefined,
          fiscal_year: fiscalYear,
          tanggal_ls: tanggalLs,
          no_ls_sipd: noLsSipd,
          bulan_kegiatan: bulanKegiatan,
          jenis_pembayaran: jenisPembayaran,
          no_sp2d: noSp2d,
          master_kegiatan_id: selectedMaster.id,
          kode_rekening_dpa: selectedMaster.kode_rekening_dpa,
          lra_item_id: selectedLra.id,
          kode_rekening_sub_kegiatan: selectedLra.kode_rekening_sub_kegiatan,
          uraian_sub_kegiatan: selectedLra.uraian_kegiatan,
          pagu_anggaran: paguAnggaran,
          anggaran_dicairkan: anggaranDicairkan,
          saldo_kode_rekening: saldoKodeRekening,
          actor_id: profile.id,
        },
        useLocal,
      );
      await onDataChanged();
      setFeedback({
        type: 'success',
        text: editingId
          ? `Transaksi BKU #${saved.no_urut} berhasil diperbarui.`
          : `Transaksi BKU #${saved.no_urut} berhasil disimpan. Anda dapat langsung mencetak Kuitansi di tabel bawah.`,
      });
      resetForm();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan transaksi BKU.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (item: BkuTransaksiItem) => {
    const ok = window.confirm(
      `Hapus transaksi BKU #${item.no_urut} (${item.no_ls_sipd} - ${formatRupiah(item.anggaran_dicairkan)})?`,
    );
    if (!ok) return;
    setFeedback(null);
    try {
      await deleteBkuTransaksi(item.id, useLocal);
      await onDataChanged();
      if (editingId === item.id) resetForm();
      setFeedback({ type: 'success', text: 'Transaksi BKU berhasil dihapus.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus transaksi BKU.',
      });
    }
  };

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      await exportWorkflowToExcel({ masterKegiatan, lraItems, bkuItems }, fiscalYear);
    } finally {
      setExporting(false);
    }
  };

  const handleImportExcel = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFeedback(null);
    setImporting(true);
    try {
      const res = await importBkuFromExcel(file, {
        fiscalYear,
        actorId: profile.id,
        existingMaster: masterKegiatan,
        existingLra: lraItems,
        existingBku: bkuItems,
        useLocal,
      });
      await onDataChanged();
      const detailErr = res.errors.length > 0 ? ` Catatan: ${res.errors.slice(0, 2).join(' ')}` : '';
      setFeedback({
        type: res.inserted > 0 ? 'success' : 'error',
        text: `Impor Excel BKU selesai: ${res.inserted} transaksi ditambahkan, ${res.skipped} dilewati.${detailErr}`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengimpor file Excel BKU.',
      });
    } finally {
      setImporting(false);
    }
  };

  const filteredBku = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bkuItems.filter((item) => {
      if (filterBulan !== 'ALL' && item.bulan_kegiatan !== filterBulan) return false;
      if (filterJenis !== 'ALL' && item.jenis_pembayaran !== filterJenis) return false;
      if (!q) return true;
      return (
        item.no_ls_sipd.toLowerCase().includes(q) ||
        item.no_sp2d.toLowerCase().includes(q) ||
        item.kode_rekening_dpa.toLowerCase().includes(q) ||
        item.kode_rekening_sub_kegiatan.toLowerCase().includes(q) ||
        item.uraian_sub_kegiatan.toLowerCase().includes(q)
      );
    });
  }, [bkuItems, filterBulan, filterJenis, search]);

  const kpi = useMemo(() => {
    let totalAll = 0;
    let totalLs = 0;
    let totalGuUp = 0;
    for (const b of filteredBku) {
      totalAll += b.anggaran_dicairkan;
      if (b.jenis_pembayaran === 'LS') totalLs += b.anggaran_dicairkan;
      else totalGuUp += b.anggaran_dicairkan;
    }
    return { count: filteredBku.length, totalAll, totalLs, totalGuUp };
  }, [filteredBku]);

  return (
    <div className="space-y-6">
      {/* Header Langkah 3 */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-[#2B3052] dark:bg-[#1D213B]">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-emerald-500 to-teal-600 text-white shadow-sm shadow-emerald-600/25">
            <BookOpen className="h-5 w-5" />
          </div>
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
              LANGKAH 3 DARI 4 · BUKU KAS UMUM (BKU)
            </div>
            <h2 className="mt-1 font-display text-lg font-bold text-slate-900 dark:text-white">
              Buku Kas Umum (BKU) &amp; Pencairan Rekening Sub Kegiatan
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Input transaksi LS / GU / UP-GU berdasarkan No LS SIPD dan No SP2D. Setiap transaksi
              siap diterbitkan menjadi Kuitansi resmi.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void downloadWorkflowTemplateExcel('bku')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 dark:border-[#2B3052] dark:bg-[#15182D] dark:text-slate-200 dark:hover:bg-[#242847]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Template</span>
          </button>

          <label
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-violet-200 bg-violet-50 px-3.5 py-2.5 text-xs font-semibold text-[#7C3AED] transition-colors hover:bg-violet-100 dark:border-violet-500/30 dark:bg-violet-500/15 dark:text-violet-300 ${
              importing ? 'pointer-events-none opacity-60' : ''
            }`}
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{importing ? 'Mengunggah...' : 'Unggah Excel'}</span>
            <input
              type="file"
              accept=".xlsx,.xls"
              onChange={(e) => void handleImportExcel(e)}
              className="hidden"
            />
          </label>

          <button
            type="button"
            onClick={() => void handleExportExcel()}
            disabled={exporting}
            className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 disabled:opacity-60 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300"
          >
            <FileSpreadsheet className="h-4 w-4" />
            <span>{exporting ? 'Mengekspor...' : 'Ekspor Excel (Master, LRA, BKU)'}</span>
          </button>
        </div>
      </div>

      {/* Ringkasan BKU */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-[#2B3052] dark:bg-[#1D213B]">
          <div className="text-xs text-slate-500 dark:text-slate-400">Jumlah Transaksi BKU</div>
          <div className="mt-1.5 font-display text-xl font-bold text-slate-900 tabular-nums dark:text-white">
            {kpi.count} Transaksi
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Siap cetak kuitansi per sub kegiatan
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-[#2B3052] dark:bg-[#1D213B]">
          <div className="text-xs text-slate-500 dark:text-slate-400">Total Anggaran Dicairkan</div>
          <div className="mt-1.5 font-display text-xl font-bold text-emerald-600 tabular-nums dark:text-emerald-400">
            {formatRupiah(kpi.totalAll)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Seluruh mekanisme pembayaran
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-[#2B3052] dark:bg-[#1D213B]">
          <div className="text-xs text-slate-500 dark:text-slate-400">Realisasi Pembayaran LS</div>
          <div className="mt-1.5 font-display text-xl font-bold text-[#7C3AED] tabular-nums dark:text-violet-300">
            {formatRupiah(kpi.totalLs)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Langsung (LS SIPD)
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-[#2B3052] dark:bg-[#1D213B]">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Realisasi GU &amp; UP/GU
          </div>
          <div className="mt-1.5 font-display text-xl font-bold text-[#06B6D4] tabular-nums">
            {formatRupiah(kpi.totalGuUp)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Ganti Uang / Uang Persediaan
          </div>
        </div>
      </div>

      {lraItems.length === 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300/70 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <span>
            Belum ada Kode Rekening Sub Kegiatan pada LRA. Silakan isi{' '}
            <strong>Langkah 2: Laporan Realisasi Anggaran (LRA)</strong> terlebih dahulu.
          </span>
          <button
            type="button"
            onClick={onNavigateToLra}
            className="rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-700"
          >
            Buka Menu LRA
          </button>
        </div>
      )}

      {feedback && (
        <div
          role="alert"
          className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200'
              : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Formulir Input BKU */}
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-[#2B3052] dark:bg-[#1D213B]"
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              {editingId ? 'Edit Transaksi BKU' : 'Input Transaksi Buku Kas Umum (BKU)'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Memilih Kode Rekening Sub Kegiatan otomatis menarik Uraian, Pagu Anggaran, dan
              menghitung Saldo Kode Rekening (tetap dapat diedit manual).
            </p>
          </div>
          <div className="flex items-center gap-2">
            {(paguManualOverride || saldoManualOverride) && (
              <button
                type="button"
                onClick={handleRecalculateAuto}
                className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-200 bg-cyan-50 px-3 py-1.5 text-xs font-semibold text-cyan-700 hover:bg-cyan-100 dark:border-cyan-500/30 dark:bg-cyan-500/15 dark:text-cyan-300"
              >
                <Calculator className="h-3.5 w-3.5" />
                <span>Hitung Otomatis dari LRA</span>
              </button>
            )}
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-[#2B3052] dark:text-slate-300 dark:hover:bg-white/5"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Batal Edit</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {/* 1. Tanggal Pembuatan LS */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
              1. Tanggal Pembuatan LS <span className="text-rose-500">*</span>
            </label>
            <input
              type="date"
              required
              value={tanggalLs}
              onChange={(e) => {
                const nextDate = e.target.value;
                setTanggalLs(nextDate);
                if (nextDate) {
                  setBulanKegiatan(monthFromIsoDate(nextDate));
                }
              }}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs font-medium text-slate-900 focus:border-[#7C3AED] focus:bg-white dark:focus:bg-[#1D213B] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
            />
          </div>

          {/* 2. Bulan Kegiatan */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
              2. Bulan Kegiatan <span className="text-rose-500">*</span>
            </label>
            <select
              required
              value={bulanKegiatan}
              onChange={(e) => setBulanKegiatan(e.target.value as BulanKegiatan)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs font-medium text-slate-900 focus:border-[#7C3AED] focus:bg-white dark:focus:bg-[#1D213B] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
            >
              {BULAN_INDONESIA.map((bln) => (
                <option key={bln} value={bln}>
                  {bln}
                </option>
              ))}
            </select>
          </div>

          {/* 3. Jenis Pembayaran */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
              3. Jenis Pembayaran <span className="text-rose-500">*</span>
            </label>
            <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-1 dark:border-[#2B3052] dark:bg-[#15182D]">
              {(['LS', 'GU', 'UP/GU'] as const).map((jenis) => (
                <button
                  key={jenis}
                  type="button"
                  onClick={() => setJenisPembayaran(jenis)}
                  className={`rounded-lg py-1.5 text-xs font-bold transition-colors ${
                    jenisPembayaran === jenis
                      ? 'bg-linear-to-r from-[#7C3AED] to-[#9333EA] text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  {jenis}
                </button>
              ))}
            </div>
          </div>

          {/* 4. No LS dari SIPD */}
          <div className="lg:col-span-2">
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
              4. No LS (Diambil dari Aplikasi SIPD) <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              placeholder="Contoh: 32.72/03.0/000108/LS/1.02.0.00.0.00.01.0000/P2/5/2026"
              value={noLsSipd}
              onChange={(e) => setNoLsSipd(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 font-mono text-xs text-slate-900 focus:border-[#7C3AED] focus:bg-white dark:focus:bg-[#1D213B] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
            />
          </div>

          {/* 5. No SP2D */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
              5. No SP2D
            </label>
            <input
              type="text"
              placeholder="Masukkan Nomor SP2D..."
              value={noSp2d}
              onChange={(e) => setNoSp2d(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 font-mono text-xs text-slate-900 focus:border-[#7C3AED] focus:bg-white dark:focus:bg-[#1D213B] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
            />
          </div>

          {/* 6. Pilih Kode Rekening DPA Kegiatan */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
              6. Pilih Kode Rekening DPA Kegiatan <span className="text-rose-500">*</span>
            </label>
            <select
              required
              value={masterKegiatanId}
              onChange={(e) => {
                setMasterKegiatanId(e.target.value);
                setPaguManualOverride(false);
                setSaldoManualOverride(false);
              }}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs font-medium text-slate-900 focus:border-[#7C3AED] focus:bg-white dark:focus:bg-[#1D213B] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
            >
              <option value="">-- Pilih Kode Rekening DPA Kegiatan --</option>
              {masterKegiatan.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.kode_rekening_dpa} [{m.tahap_dpa || 'DPA Murni'}] — {m.nama_kegiatan}
                </option>
              ))}
            </select>
          </div>

          {/* 7. Pilih No Kode Rekening Sub Kegiatan */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
              7. Pilih No Kode Rekening Sub Kegiatan <span className="text-rose-500">*</span>
            </label>
            <select
              required
              value={lraItemId}
              onChange={(e) => {
                const nextId = e.target.value;
                setLraItemId(nextId);
                const found = lraById.get(nextId);
                if (found) {
                  setPaguAnggaran(found.pagu_anggaran);
                  setPaguManualOverride(false);
                  setSaldoManualOverride(false);
                }
              }}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs font-medium text-slate-900 focus:border-[#7C3AED] focus:bg-white dark:focus:bg-[#1D213B] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
            >
              <option value="">
                {availableLraForMaster.length === 0
                  ? '-- Belum ada Sub Kegiatan pada DPA ini --'
                  : '-- Pilih Kode Rekening Sub Kegiatan --'}
              </option>
              {availableLraForMaster.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.kode_rekening_sub_kegiatan}
                  {l.sumber_anggaran ? ` (${l.sumber_anggaran})` : ''} — {l.uraian_kegiatan}
                </option>
              ))}
            </select>
          </div>

          {/* 8. Otomatis Menarik Uraian Kode Rekening Sub Kegiatan */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
              8. Uraian Kode Rekening Sub Kegiatan (Otomatis)
            </label>
            <input
              type="text"
              readOnly
              value={selectedLra?.uraian_kegiatan ?? ''}
              placeholder="Terisi otomatis saat memilih Kode Sub Kegiatan"
              className="w-full rounded-xl border border-violet-200/80 bg-violet-50/50 px-3.5 py-2.5 text-xs font-semibold text-slate-900 focus:outline-none dark:border-violet-500/30 dark:bg-violet-500/10 dark:text-violet-100"
            />
          </div>

          {/* 9. Pagu Anggaran Kegiatan Terkait */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                9. Pagu Anggaran Kegiatan Terkait
              </label>
              <span className="text-[10px] font-medium text-slate-400">
                {paguManualOverride ? 'Manual' : 'Otomatis LRA'}
              </span>
            </div>
            <div className="relative">
              <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-xs font-semibold text-slate-400">
                Rp
              </span>
              <input
                type="text"
                inputMode="numeric"
                value={formatInputDigits(paguAnggaran)}
                onChange={(e) => {
                  setPaguAnggaran(parseDigits(e.target.value));
                  setPaguManualOverride(true);
                }}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pr-3.5 pl-9 font-mono text-xs font-semibold text-slate-900 focus:border-[#7C3AED] focus:bg-white dark:focus:bg-[#1D213B] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
              />
            </div>
            {previousRealisasiSubKegiatan > 0 && (
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Sudah cair sebelumnya: {formatRupiah(previousRealisasiSubKegiatan)}
              </div>
            )}
          </div>

          {/* 10. Anggaran yang Dicairkan */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
              10. Anggaran yang Dicairkan (Rp) <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-xs font-semibold text-emerald-600">
                Rp
              </span>
              <input
                type="text"
                inputMode="numeric"
                required
                placeholder="Contoh: 45.245.265"
                value={anggaranDicairkan === 0 ? '' : formatInputDigits(anggaranDicairkan)}
                onChange={(e) => setAnggaranDicairkan(Math.abs(parseDigits(e.target.value)))}
                className="w-full rounded-xl border border-emerald-300 bg-emerald-50/40 py-2.5 pr-3.5 pl-9 font-mono text-xs font-bold text-slate-900 focus:border-emerald-500 focus:bg-white dark:focus:bg-[#1D213B] focus:outline-none dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-white"
              />
            </div>
          </div>

          {/* 11. Saldo Kode Rekening Terkait */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                11. Saldo Kode Rekening Terkait
              </label>
              <span className="text-[10px] font-medium text-slate-400">
                {saldoManualOverride ? 'Manual' : 'Hitung Otomatis'}
              </span>
            </div>
            <div className="relative">
              <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-xs font-semibold text-slate-400">
                Rp
              </span>
              <input
                type="text"
                inputMode="numeric"
                value={formatInputDigits(saldoKodeRekening)}
                onChange={(e) => {
                  setSaldoKodeRekening(parseDigits(e.target.value));
                  setSaldoManualOverride(true);
                }}
                className={`w-full rounded-xl border bg-slate-50/70 py-2.5 pr-3.5 pl-9 font-mono text-xs font-semibold focus:bg-white dark:focus:bg-[#1D213B] focus:outline-none dark:bg-[#15182D] ${
                  saldoKodeRekening < 0
                    ? 'border-rose-300 text-rose-600 dark:border-rose-500/40 dark:text-rose-400'
                    : 'border-slate-200 text-slate-900 focus:border-[#7C3AED] dark:border-[#2B3052] dark:text-white'
                }`}
              />
            </div>
          </div>
        </div>

        <div className="mt-5 flex justify-end">
          <button
            type="submit"
            disabled={submitting || lraItems.length === 0}
            className="inline-flex items-center gap-2 rounded-xl bg-linear-to-r from-[#7C3AED] to-[#9333EA] px-5 py-2.5 text-xs font-semibold text-white shadow-sm shadow-violet-600/25 transition-opacity hover:opacity-95 disabled:opacity-60"
          >
            <Plus className="h-4 w-4" />
            <span>
              {submitting
                ? 'Menyimpan...'
                : editingId
                  ? 'Simpan Perubahan BKU'
                  : 'Simpan Transaksi BKU'}
            </span>
          </button>
        </div>
      </form>

      {/* Tabel BKU & Tombol Cetak Kuitansi */}
      <div className="rounded-2xl border border-slate-200/80 bg-white shadow-xs dark:border-[#2B3052] dark:bg-[#1D213B]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 p-5 dark:border-[#2B3052]">
          <div>
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              Daftar Transaksi Buku Kas Umum ({filteredBku.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Klik tombol <strong>Kuitansi</strong> di kolom kanan untuk membuka &amp; mencetak
              Kuitansi dari transaksi belanja tersebut.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Cari No LS, SP2D, rekening..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-56 rounded-xl border border-slate-200 bg-slate-50/70 py-2 pr-3 pl-8 text-xs text-slate-800 focus:border-[#7C3AED] focus:bg-white dark:focus:bg-[#1D213B] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
              />
            </div>

            <select
              value={filterBulan}
              onChange={(e) => setFilterBulan(e.target.value)}
              aria-label="Filter Bulan"
              className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs font-medium text-slate-700 focus:border-[#7C3AED] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-slate-200"
            >
              <option value="ALL">Semua Bulan</option>
              {BULAN_INDONESIA.map((bln) => (
                <option key={bln} value={bln}>
                  {bln}
                </option>
              ))}
            </select>

            <select
              value={filterJenis}
              onChange={(e) => setFilterJenis(e.target.value)}
              aria-label="Filter Jenis Pembayaran"
              className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs font-medium text-slate-700 focus:border-[#7C3AED] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-slate-200"
            >
              <option value="ALL">Semua Jenis</option>
              <option value="LS">LS</option>
              <option value="GU">GU</option>
              <option value="UP/GU">UP/GU</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50/80 text-[11px] font-semibold tracking-wider text-slate-500 uppercase dark:border-[#2B3052] dark:bg-[#171A30] dark:text-slate-400">
                <th className="px-3.5 py-3">No</th>
                <th className="px-3.5 py-3">Tgl LS &amp; Bulan</th>
                <th className="px-3.5 py-3">No LS (SIPD) &amp; SP2D</th>
                <th className="px-3.5 py-3">Jenis</th>
                <th className="px-3.5 py-3">Rekening DPA &amp; Sub Kegiatan</th>
                <th className="px-3.5 py-3 text-right">Pagu</th>
                <th className="px-3.5 py-3 text-right">Dicairkan</th>
                <th className="px-3.5 py-3 text-right">Saldo Rekening</th>
                <th className="px-3.5 py-3 text-right">Kuitansi &amp; Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 dark:divide-[#2B3052]">
              {filteredBku.length === 0 ? (
                <tr>
                  <td
                    colSpan={9}
                    className="px-4 py-10 text-center text-xs text-slate-500 dark:text-slate-400"
                  >
                    Belum ada transaksi BKU tercatat.
                  </td>
                </tr>
              ) : (
              filteredBku.map((item, idx) => {
                  const master = masterById.get(item.master_kegiatan_id);
                  const lra = lraById.get(item.lra_item_id);
                  const sumber = lra?.sumber_anggaran || master?.sumber_anggaran || '';
                  return (
                    <tr
                      key={item.id}
                      className="transition-colors hover:bg-slate-50/80 dark:hover:bg-white/4"
                    >
                      <td className="px-3.5 py-3.5 font-bold text-slate-700 tabular-nums dark:text-slate-200">
                        {item.no_urut || idx + 1}
                      </td>
                      <td className="px-3.5 py-3.5 whitespace-nowrap">
                        <div className="font-semibold text-slate-900 tabular-nums dark:text-white">
                          {formatTanggalGarisMiring(item.tanggal_ls)}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Bulan {item.bulan_kegiatan}
                        </div>
                      </td>
                      <td className="max-w-xs px-3.5 py-3.5">
                        <div
                          className="truncate font-mono text-[11px] font-semibold text-slate-900 dark:text-white"
                          title={item.no_ls_sipd}
                        >
                          LS: {item.no_ls_sipd}
                        </div>
                        <div
                          className="mt-0.5 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400"
                          title={item.no_sp2d}
                        >
                          SP2D: {item.no_sp2d || '-'}
                        </div>
                      </td>
                      <td className="px-3.5 py-3.5 whitespace-nowrap">
                        <span
                          className={`inline-flex rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                            item.jenis_pembayaran === 'LS'
                              ? 'bg-violet-50 text-[#7C3AED] dark:bg-violet-500/15 dark:text-violet-300'
                              : 'bg-cyan-50 text-cyan-700 dark:bg-cyan-500/15 dark:text-cyan-300'
                          }`}
                        >
                          {item.jenis_pembayaran}
                        </span>
                      </td>
                      <td className="max-w-xs px-3.5 py-3.5">
                        <div className="font-mono text-[11px] font-semibold text-[#7C3AED] dark:text-violet-300">
                          {item.kode_rekening_dpa}
                          {sumber ? `_${sumber}` : ''}.
                          {item.kode_rekening_sub_kegiatan}
                        </div>
                        <div className="mt-0.5 font-medium text-slate-800 dark:text-slate-100">
                          {item.uraian_sub_kegiatan}
                        </div>
                      </td>
                      <td className="px-3.5 py-3.5 text-right font-medium text-slate-700 tabular-nums whitespace-nowrap dark:text-slate-300">
                        {formatRupiah(item.pagu_anggaran)}
                      </td>
                      <td className="px-3.5 py-3.5 text-right font-bold text-emerald-600 tabular-nums whitespace-nowrap dark:text-emerald-400">
                        {formatRupiah(item.anggaran_dicairkan)}
                      </td>
                      <td className="px-3.5 py-3.5 text-right font-semibold text-slate-800 tabular-nums whitespace-nowrap dark:text-slate-200">
                        {formatRupiah(item.saldo_kode_rekening)}
                      </td>
                      <td className="px-3.5 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenKuitansi(item.id)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white shadow-xs hover:bg-emerald-700"
                          >
                            <Printer className="h-3.5 w-3.5" />
                            <span>Kuitansi</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleEdit(item)}
                            aria-label="Edit BKU"
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-[#2B3052] dark:text-slate-300 dark:hover:bg-white/10"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(item)}
                            aria-label="Hapus BKU"
                            className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50 dark:border-rose-500/30 dark:text-rose-400 dark:hover:bg-rose-500/15"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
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
