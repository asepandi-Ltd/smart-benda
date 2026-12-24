import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Download,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { formatRupiah } from '../../lib/format.ts';
import {
  deleteLraRekening,
  downloadWorkflowTemplateExcel,
  importLraFromExcel,
  saveLraRekening,
} from '../../services/workflowService.ts';
import type { Profile } from '../../types/smartbpp.ts';
import type {
  BkuTransaksiItem,
  LraRekeningItem,
  MasterKegiatanDpa,
} from '../../types/workflow.ts';

interface LraViewProps {
  profile: Profile;
  fiscalYear: number;
  useLocal: boolean;
  selectedMasterIdFromNav?: string | null;
  masterKegiatan: MasterKegiatanDpa[];
  lraItems: LraRekeningItem[];
  bkuItems: BkuTransaksiItem[];
  onDataChanged: () => Promise<void>;
  onNavigateToMaster: () => void;
  onProceedToBku: (masterId?: string, lraId?: string) => void;
}

function parseDigits(raw: string): number {
  const cleaned = raw.replace(/[^\d]/g, '');
  return cleaned ? Number(cleaned) : 0;
}

const SUMBER_ANGGARAN_SUGGESTIONS = [
  'DBHCHT',
  'DAU',
  'DAK-NF',
  'DAK Fisik',
  'APBD',
  'BOK',
  'BLUD',
];

function formatInputDigits(val: number): string {
  if (!val) return '';
  return new Intl.NumberFormat('id-ID').format(val);
}

export function LraView({
  profile,
  fiscalYear,
  useLocal,
  selectedMasterIdFromNav,
  masterKegiatan,
  lraItems,
  bkuItems,
  onDataChanged,
  onNavigateToMaster,
  onProceedToBku,
}: LraViewProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [masterKegiatanId, setMasterKegiatanId] = useState<string>(
    selectedMasterIdFromNav || masterKegiatan[0]?.id || '',
  );
  const [sumberAnggaran, setSumberAnggaran] = useState('');
  const [kodeSubKegiatan, setKodeSubKegiatan] = useState('');
  const [uraianKegiatan, setUraianKegiatan] = useState('');
  const [paguAnggaran, setPaguAnggaran] = useState<number>(0);

  const [search, setSearch] = useState('');
  const [filterMasterId, setFilterMasterId] = useState<string>('ALL');
  const [filterSumber, setFilterSumber] = useState<string>('ALL');
  const [submitting, setSubmitting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  useEffect(() => {
    if (selectedMasterIdFromNav) {
      setMasterKegiatanId(selectedMasterIdFromNav);
      setFilterMasterId(selectedMasterIdFromNav);
    } else if (!masterKegiatanId && masterKegiatan[0]?.id) {
      setMasterKegiatanId(masterKegiatan[0].id);
    }
  }, [selectedMasterIdFromNav, masterKegiatan, masterKegiatanId]);

  const masterById = useMemo(
    () => new Map(masterKegiatan.map((m) => [m.id, m])),
    [masterKegiatan],
  );

  const selectedMaster = masterById.get(masterKegiatanId) ?? null;

  const realisasiByLraId = useMemo(() => {
    const map = new Map<string, { total: number; txCount: number }>();
    for (const b of bkuItems) {
      const prev = map.get(b.lra_item_id) ?? { total: 0, txCount: 0 };
      prev.total += b.anggaran_dicairkan;
      prev.txCount += 1;
      map.set(b.lra_item_id, prev);
    }
    return map;
  }, [bkuItems]);

  const uniqueSumberList = useMemo(() => {
    const set = new Set<string>();
    lraItems.forEach((l) => {
      if (l.sumber_anggaran?.trim()) set.add(l.sumber_anggaran.trim());
    });
    return Array.from(set).sort();
  }, [lraItems]);

  const filteredLra = useMemo(() => {
    const q = search.trim().toLowerCase();
    return lraItems.filter((item) => {
      const itemSumber = item.sumber_anggaran?.trim() || '';
      if (filterMasterId !== 'ALL' && item.master_kegiatan_id !== filterMasterId) return false;
      if (filterSumber !== 'ALL' && itemSumber !== filterSumber) return false;
      if (!q) return true;
      const master = masterById.get(item.master_kegiatan_id);
      return (
        item.kode_rekening_kegiatan.toLowerCase().includes(q) ||
        item.kode_rekening_sub_kegiatan.toLowerCase().includes(q) ||
        item.uraian_kegiatan.toLowerCase().includes(q) ||
        itemSumber.toLowerCase().includes(q) ||
        (master?.nama_kegiatan.toLowerCase().includes(q) ?? false)
      );
    });
  }, [lraItems, filterMasterId, filterSumber, search, masterById]);

  const summary = useMemo(() => {
    let totalPagu = 0;
    let totalRealisasi = 0;
    for (const item of filteredLra) {
      totalPagu += item.pagu_anggaran;
      totalRealisasi += realisasiByLraId.get(item.id)?.total ?? 0;
    }
    const sisa = totalPagu - totalRealisasi;
    const persen = totalPagu > 0 ? (totalRealisasi / totalPagu) * 100 : 0;
    return { totalPagu, totalRealisasi, sisa, persen };
  }, [filteredLra, realisasiByLraId]);

  const resetForm = () => {
    setEditingId(null);
    setSumberAnggaran('');
    setKodeSubKegiatan('');
    setUraianKegiatan('');
    setPaguAnggaran(0);
  };

  const handleEdit = (item: LraRekeningItem) => {
    setFeedback(null);
    setEditingId(item.id);
    setMasterKegiatanId(item.master_kegiatan_id);
    setSumberAnggaran(item.sumber_anggaran || '');
    setKodeSubKegiatan(item.kode_rekening_sub_kegiatan);
    setUraianKegiatan(item.uraian_kegiatan);
    setPaguAnggaran(item.pagu_anggaran);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!selectedMaster) {
      setFeedback({
        type: 'error',
        text: 'Pilih Kode Rekening Kegiatan dari Database Master terlebih dahulu.',
      });
      return;
    }
    setSubmitting(true);
    try {
      await saveLraRekening(
        {
          id: editingId ?? undefined,
          fiscal_year: fiscalYear,
          master_kegiatan_id: selectedMaster.id,
          kode_rekening_kegiatan: selectedMaster.kode_rekening_dpa,
          sumber_anggaran: sumberAnggaran,
          kode_rekening_sub_kegiatan: kodeSubKegiatan,
          uraian_kegiatan: uraianKegiatan,
          pagu_anggaran: paguAnggaran,
          actor_id: profile.id,
        },
        useLocal,
      );
      await onDataChanged();
      setFeedback({
        type: 'success',
        text: editingId
          ? 'Data Laporan Realisasi Anggaran (LRA) berhasil diperbarui.'
          : 'Rekening Sub Kegiatan & Pagu Anggaran berhasil ditambahkan ke LRA.',
      });
      resetForm();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan data LRA.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (item: LraRekeningItem) => {
    const ok = window.confirm(
      `Hapus Kode Rekening Sub Kegiatan "${item.kode_rekening_sub_kegiatan} - ${item.uraian_kegiatan}" dari LRA?`,
    );
    if (!ok) return;
    setFeedback(null);
    try {
      await deleteLraRekening(item.id, useLocal);
      await onDataChanged();
      if (editingId === item.id) resetForm();
      setFeedback({ type: 'success', text: 'Baris LRA berhasil dihapus.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus baris LRA.',
      });
    }
  };

  const handleImportExcel = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFeedback(null);
    setImporting(true);
    try {
      const res = await importLraFromExcel(file, {
        fiscalYear,
        actorId: profile.id,
        existingMaster: masterKegiatan,
        existingLra: lraItems,
        useLocal,
      });
      await onDataChanged();
      const detailErr = res.errors.length > 0 ? ` Catatan: ${res.errors.slice(0, 2).join(' ')}` : '';
      setFeedback({
        type: res.inserted + res.updated > 0 ? 'success' : 'error',
        text: `Impor Excel LRA selesai: ${res.inserted} baru, ${res.updated} diperbarui, ${res.skipped} dilewati.${detailErr}`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengimpor file Excel LRA.',
      });
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Langkah 2 */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-[#2B3052] dark:bg-[#1D213B]">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-[#06B6D4] to-[#0284C7] text-white shadow-sm shadow-cyan-600/25">
            <BarChart3 className="h-5 w-5" />
          </div>
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-cyan-50 px-2.5 py-0.5 text-[11px] font-semibold text-cyan-700 dark:bg-cyan-500/15 dark:text-cyan-300">
              LANGKAH 2 DARI 4 · LAPORAN REALISASI ANGGARAN (LRA)
            </div>
            <h2 className="mt-1 font-display text-lg font-bold text-slate-900 dark:text-white">
              Laporan Realisasi Anggaran (LRA)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Input Kode Rekening Kegiatan, Kode Rekening Sub Kegiatan, Nama Uraian Kegiatan, dan
              Pagu Anggaran. Realisasi &amp; sisa pagu terhitung otomatis dari pencairan BKU.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void downloadWorkflowTemplateExcel('lra')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 dark:border-[#2B3052] dark:bg-[#15182D] dark:text-slate-200 dark:hover:bg-[#242847]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Template</span>
          </button>

          <label
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300 ${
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
            onClick={() => onProceedToBku()}
            className="inline-flex items-center gap-2 rounded-xl bg-linear-to-r from-[#7C3AED] to-[#9333EA] px-4 py-2.5 text-xs font-semibold text-white shadow-sm shadow-violet-600/25 transition-opacity hover:opacity-95"
          >
            <span>Lanjut ke Langkah 3: Input BKU</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Kartu Ringkasan LRA */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-[#2B3052] dark:bg-[#1D213B]">
          <div className="text-xs text-slate-500 dark:text-slate-400">Total Pagu Anggaran</div>
          <div className="mt-1.5 font-display text-xl font-bold text-slate-900 tabular-nums dark:text-white">
            {formatRupiah(summary.totalPagu)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {filteredLra.length} kode rekening sub kegiatan
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-[#2B3052] dark:bg-[#1D213B]">
          <div className="text-xs text-slate-500 dark:text-slate-400">Total Realisasi (BKU)</div>
          <div className="mt-1.5 font-display text-xl font-bold text-[#06B6D4] tabular-nums">
            {formatRupiah(summary.totalRealisasi)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Akumulasi anggaran dicairkan
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-[#2B3052] dark:bg-[#1D213B]">
          <div className="text-xs text-slate-500 dark:text-slate-400">Sisa Pagu Anggaran</div>
          <div
            className={`mt-1.5 font-display text-xl font-bold tabular-nums ${
              summary.sisa < 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {formatRupiah(summary.sisa)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Pagu dikurangi pencairan BKU
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-[#2B3052] dark:bg-[#1D213B]">
          <div className="text-xs text-slate-500 dark:text-slate-400">Persentase Realisasi</div>
          <div className="mt-1.5 font-display text-xl font-bold text-[#7C3AED] tabular-nums dark:text-violet-300">
            {summary.persen.toFixed(2)}%
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-[#252A4B]">
            <div
              className="h-full rounded-full bg-linear-to-r from-[#7C3AED] to-[#06B6D4]"
              style={{ width: `${Math.min(100, Math.max(0, summary.persen))}%` }}
            />
          </div>
        </div>
      </div>

      {masterKegiatan.length === 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300/70 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <span>
            Database Master Kegiatan masih kosong. Silakan isi{' '}
            <strong>Langkah 1: Database Master</strong> terlebih dahulu sebelum membuat LRA.
          </span>
          <button
            type="button"
            onClick={onNavigateToMaster}
            className="rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-700"
          >
            Buka Database Master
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

      {/* Form Input LRA */}
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-[#2B3052] dark:bg-[#1D213B]"
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              {editingId ? 'Edit Rincian Rekening LRA' : 'Input Rincian Rekening LRA'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Uraian dan pagu anggaran yang diinput di sini akan otomatis ditarik saat mengisi BKU.
            </p>
          </div>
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

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Kode Rekening Kegiatan (dari Database Master) <span className="text-rose-500">*</span>
            </label>
            <select
              required
              value={masterKegiatanId}
              onChange={(e) => setMasterKegiatanId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs font-medium text-slate-900 focus:border-[#7C3AED] focus:bg-white dark:focus:bg-[#1D213B] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
            >
              <option value="">-- Pilih Kode Rekening DPA Kegiatan --</option>
              {masterKegiatan.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.kode_rekening_dpa} [{m.tahap_dpa || 'DPA Murni'}] — {m.nama_kegiatan}
                </option>
              ))}
            </select>
            {selectedMaster && (
              <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                PPTK: <strong className="text-slate-700 dark:text-slate-200">{selectedMaster.pptk_nama}</strong>{' '}
                · Tahap: <strong className="text-violet-600 dark:text-violet-300">{selectedMaster.tahap_dpa || 'DPA Murni'}</strong>
              </div>
            )}
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Sumber Anggaran <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              placeholder="Ketik atau pilih di bawah (mis. DBHCHT)"
              value={sumberAnggaran}
              onChange={(e) => setSumberAnggaran(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs font-semibold text-slate-900 focus:border-[#7C3AED] focus:bg-white dark:focus:bg-[#1D213B] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
            />
            <div className="mt-1.5 flex flex-wrap gap-1">
              {SUMBER_ANGGARAN_SUGGESTIONS.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setSumberAnggaran(item)}
                  className={`rounded-md px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                    sumberAnggaran === item
                      ? 'bg-[#7C3AED] text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-[#252A4B] dark:text-slate-300 dark:hover:bg-[#2F355E]'
                  }`}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Kode Rekening Sub Kegiatan <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              placeholder="Contoh: 5.1.02.01.01.0037"
              value={kodeSubKegiatan}
              onChange={(e) => setKodeSubKegiatan(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 font-mono text-xs text-slate-900 focus:border-[#7C3AED] focus:bg-white dark:focus:bg-[#1D213B] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Nama Uraian Kegiatan <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              placeholder="Contoh: Belanja Obat-Obatan-Obat"
              value={uraianKegiatan}
              onChange={(e) => setUraianKegiatan(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs text-slate-900 focus:border-[#7C3AED] focus:bg-white dark:focus:bg-[#1D213B] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Pagu Anggaran (Rp) <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-xs font-semibold text-slate-400">
                Rp
              </span>
              <input
                type="text"
                inputMode="numeric"
                required
                placeholder="0"
                value={formatInputDigits(paguAnggaran)}
                onChange={(e) => setPaguAnggaran(parseDigits(e.target.value))}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pr-3.5 pl-9 font-mono text-xs font-semibold text-slate-900 focus:border-[#7C3AED] focus:bg-white dark:focus:bg-[#1D213B] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
              />
            </div>
          </div>
        </div>

        <div className="mt-5 flex justify-end">
          <button
            type="submit"
            disabled={submitting || masterKegiatan.length === 0}
            className="inline-flex items-center gap-2 rounded-xl bg-linear-to-r from-[#7C3AED] to-[#9333EA] px-5 py-2.5 text-xs font-semibold text-white shadow-sm shadow-violet-600/25 transition-opacity hover:opacity-95 disabled:opacity-60"
          >
            <Plus className="h-4 w-4" />
            <span>
              {submitting
                ? 'Menyimpan...'
                : editingId
                  ? 'Simpan Perubahan LRA'
                  : 'Simpan ke LRA'}
            </span>
          </button>
        </div>
      </form>

      {/* Tabel Laporan Realisasi Anggaran */}
      <div className="rounded-2xl border border-slate-200/80 bg-white shadow-xs dark:border-[#2B3052] dark:bg-[#1D213B]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 p-5 dark:border-[#2B3052]">
          <div>
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              Tabel Laporan Realisasi Anggaran ({filteredLra.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Memantau perbandingan Pagu Anggaran terhadap Realisasi Belanja pada BKU.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Cari kode rekening / uraian..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-56 rounded-xl border border-slate-200 bg-slate-50/70 py-2 pr-3 pl-8 text-xs text-slate-800 focus:border-[#7C3AED] focus:bg-white dark:focus:bg-[#1D213B] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
              />
            </div>

            <select
              value={filterMasterId}
              onChange={(e) => setFilterMasterId(e.target.value)}
              aria-label="Filter Kegiatan DPA"
              className="max-w-xs rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs font-medium text-slate-700 focus:border-[#7C3AED] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-slate-200"
            >
              <option value="ALL">Semua Kegiatan DPA</option>
              {masterKegiatan.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.kode_rekening_dpa} ({m.tahap_dpa || 'DPA Murni'})
                </option>
              ))}
            </select>

            <select
              value={filterSumber}
              onChange={(e) => setFilterSumber(e.target.value)}
              aria-label="Filter Sumber Anggaran"
              className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs font-medium text-slate-700 focus:border-[#7C3AED] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-slate-200"
            >
              <option value="ALL">Semua Sumber Anggaran</option>
              {uniqueSumberList.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50/80 text-[11px] font-semibold tracking-wider text-slate-500 uppercase dark:border-[#2B3052] dark:bg-[#171A30] dark:text-slate-400">
                <th className="px-4 py-3">No</th>
                <th className="px-4 py-3">Kode Rekening Kegiatan</th>
                <th className="px-4 py-3">Kode Rekening Sub Kegiatan</th>
                <th className="px-4 py-3">Nama Uraian Kegiatan</th>
                <th className="px-4 py-3 text-right">Pagu Anggaran</th>
                <th className="px-4 py-3 text-right">Realisasi (BKU)</th>
                <th className="px-4 py-3 text-right">Sisa Anggaran</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 dark:divide-[#2B3052]">
              {filteredLra.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-4 py-10 text-center text-xs text-slate-500 dark:text-slate-400"
                  >
                    Belum ada data LRA. Silakan input Kode Rekening Sub Kegiatan &amp; Pagu Anggaran
                    di atas.
                  </td>
                </tr>
              ) : (
                filteredLra.map((item, idx) => {
                  const master = masterById.get(item.master_kegiatan_id);
                  const real = realisasiByLraId.get(item.id) ?? { total: 0, txCount: 0 };
                  const sisa = item.pagu_anggaran - real.total;
                  const pct =
                    item.pagu_anggaran > 0 ? (real.total / item.pagu_anggaran) * 100 : 0;

                  return (
                    <tr
                      key={item.id}
                      className="transition-colors hover:bg-slate-50/80 dark:hover:bg-white/4"
                    >
                      <td className="px-4 py-3.5 font-medium text-slate-500 tabular-nums dark:text-slate-400">
                        {idx + 1}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="font-mono font-semibold text-slate-800 dark:text-slate-100">
                          {item.kode_rekening_kegiatan}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1">
                          {master && (
                            <span className="inline-block rounded bg-violet-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#7C3AED] dark:bg-violet-500/15 dark:text-violet-300">
                              {master.tahap_dpa || 'DPA Murni'}
                            </span>
                          )}
                          {(item.sumber_anggaran || master?.sumber_anggaran) && (
                            <span className="inline-block rounded bg-cyan-50 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-700 dark:bg-cyan-500/15 dark:text-cyan-300">
                              {item.sumber_anggaran || master?.sumber_anggaran}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 font-mono font-semibold text-[#7C3AED] whitespace-nowrap dark:text-violet-300">
                        {item.kode_rekening_sub_kegiatan}
                      </td>
                      <td className="max-w-sm px-4 py-3.5">
                        <div className="font-medium text-slate-900 dark:text-white">
                          {item.uraian_kegiatan}
                        </div>
                        {master && (
                          <div className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {master.nama_kegiatan}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right font-semibold text-slate-900 tabular-nums whitespace-nowrap dark:text-white">
                        {formatRupiah(item.pagu_anggaran)}
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums whitespace-nowrap">
                        <div className="font-semibold text-[#06B6D4]">
                          {formatRupiah(real.total)}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                          {real.txCount} tx ({pct.toFixed(1)}%)
                        </div>
                      </td>
                      <td
                        className={`px-4 py-3.5 text-right font-semibold tabular-nums whitespace-nowrap ${
                          sisa < 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {formatRupiah(sisa)}
                      </td>
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onProceedToBku(item.master_kegiatan_id, item.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-cyan-50 px-2.5 py-1.5 text-[11px] font-semibold text-cyan-700 hover:bg-cyan-100 dark:bg-cyan-500/15 dark:text-cyan-300 dark:hover:bg-cyan-500/25"
                          >
                            <span>Input BKU</span>
                            <ArrowRight className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleEdit(item)}
                            aria-label="Edit LRA"
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-[#2B3052] dark:text-slate-300 dark:hover:bg-white/10"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(item)}
                            aria-label="Hapus LRA"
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
