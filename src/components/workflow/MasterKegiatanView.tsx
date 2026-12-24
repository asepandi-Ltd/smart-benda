import { useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Database,
  Download,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  UserCheck,
  Wallet,
} from 'lucide-react';
import { formatRupiah } from '../../lib/format.ts';
import {
  deleteMasterKegiatan,
  downloadWorkflowTemplateExcel,
  importMasterFromExcel,
  saveMasterKegiatan,
} from '../../services/workflowService.ts';
import type { Profile } from '../../types/smartbpp.ts';
import {
  TAHAP_DPA_OPTIONS,
  type BkuTransaksiItem,
  type LraRekeningItem,
  type MasterKegiatanDpa,
} from '../../types/workflow.ts';

interface MasterKegiatanViewProps {
  profile: Profile;
  fiscalYear: number;
  useLocal: boolean;
  masterKegiatan: MasterKegiatanDpa[];
  lraItems: LraRekeningItem[];
  bkuItems: BkuTransaksiItem[];
  onDataChanged: () => Promise<void>;
  onProceedToLra: (masterId?: string) => void;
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

export function MasterKegiatanView({
  profile,
  fiscalYear,
  useLocal,
  masterKegiatan,
  lraItems,
  bkuItems,
  onDataChanged,
  onProceedToLra,
}: MasterKegiatanViewProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [tahapDpa, setTahapDpa] = useState<string>('DPA Murni');
  const [kodeRekeningDpa, setKodeRekeningDpa] = useState('');
  const [namaKegiatan, setNamaKegiatan] = useState('');
  const [pptkNama, setPptkNama] = useState('');
  const [pptkNip, setPptkNip] = useState('');
  const [sumberAnggaran, setSumberAnggaran] = useState('');

  const [search, setSearch] = useState('');
  const [filterSumber, setFilterSumber] = useState('ALL');
  const [filterTahap, setFilterTahap] = useState('ALL');
  const [submitting, setSubmitting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  const uniqueSumberList = useMemo(() => {
    const set = new Set<string>();
    masterKegiatan.forEach((m) => {
      if (m.sumber_anggaran.trim()) set.add(m.sumber_anggaran.trim());
    });
    return Array.from(set).sort();
  }, [masterKegiatan]);

  const uniquePptkCount = useMemo(() => {
    const set = new Set<string>();
    masterKegiatan.forEach((m) => {
      if (m.pptk_nama.trim()) set.add(m.pptk_nama.trim().toLowerCase());
    });
    return set.size;
  }, [masterKegiatan]);

  const statsByMaster = useMemo(() => {
    const map = new Map<string, { subCount: number; pagu: number; realisasi: number }>();
    for (const m of masterKegiatan) {
      map.set(m.id, { subCount: 0, pagu: 0, realisasi: 0 });
    }
    for (const l of lraItems) {
      const cur = map.get(l.master_kegiatan_id);
      if (cur) {
        cur.subCount += 1;
        cur.pagu += l.pagu_anggaran;
      }
    }
    for (const b of bkuItems) {
      const cur = map.get(b.master_kegiatan_id);
      if (cur) {
        cur.realisasi += b.anggaran_dicairkan;
      }
    }
    return map;
  }, [masterKegiatan, lraItems, bkuItems]);

  const uniqueTahapList = useMemo(() => {
    const set = new Set<string>(TAHAP_DPA_OPTIONS);
    masterKegiatan.forEach((m) => {
      if (m.tahap_dpa?.trim()) set.add(m.tahap_dpa.trim());
    });
    return Array.from(set);
  }, [masterKegiatan]);

  const filteredMaster = useMemo(() => {
    const q = search.trim().toLowerCase();
    return masterKegiatan.filter((m) => {
      const mTahap = m.tahap_dpa?.trim() || 'DPA Murni';
      if (filterSumber !== 'ALL' && m.sumber_anggaran !== filterSumber) return false;
      if (filterTahap !== 'ALL' && mTahap !== filterTahap) return false;
      if (!q) return true;
      return (
        mTahap.toLowerCase().includes(q) ||
        m.kode_rekening_dpa.toLowerCase().includes(q) ||
        m.nama_kegiatan.toLowerCase().includes(q) ||
        m.pptk_nama.toLowerCase().includes(q) ||
        m.pptk_nip.toLowerCase().includes(q) ||
        m.sumber_anggaran.toLowerCase().includes(q)
      );
    });
  }, [masterKegiatan, search, filterSumber, filterTahap]);

  const resetForm = () => {
    setEditingId(null);
    setTahapDpa('DPA Murni');
    setKodeRekeningDpa('');
    setNamaKegiatan('');
    setPptkNama('');
    setPptkNip('');
    setSumberAnggaran('');
  };

  const handleEdit = (item: MasterKegiatanDpa) => {
    setFeedback(null);
    setEditingId(item.id);
    setTahapDpa(item.tahap_dpa?.trim() || 'DPA Murni');
    setKodeRekeningDpa(item.kode_rekening_dpa);
    setNamaKegiatan(item.nama_kegiatan);
    setPptkNama(item.pptk_nama);
    setPptkNip(item.pptk_nip);
    setSumberAnggaran(item.sumber_anggaran);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCloneToDpaPerubahan = (item: MasterKegiatanDpa) => {
    setFeedback({
      type: 'success',
      text: `Formulir diisi dari "${item.kode_rekening_dpa}" untuk dibuat sebagai DPA Perubahan baru (tidak menimpa ${item.tahap_dpa || 'DPA Murni'}). Silakan sesuaikan bila perlu lalu simpan.`,
    });
    setEditingId(null);
    setTahapDpa(
      (item.tahap_dpa || 'DPA Murni') === 'DPA Murni' ? 'DPA Perubahan' : 'DPA Perubahan 2',
    );
    setKodeRekeningDpa(item.kode_rekening_dpa);
    setNamaKegiatan(item.nama_kegiatan);
    setPptkNama(item.pptk_nama);
    setPptkNip(item.pptk_nip);
    setSumberAnggaran(item.sumber_anggaran);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSubmitting(true);
    try {
      await saveMasterKegiatan(
        {
          id: editingId ?? undefined,
          fiscal_year: fiscalYear,
          tahap_dpa: tahapDpa,
          kode_rekening_dpa: kodeRekeningDpa,
          nama_kegiatan: namaKegiatan,
          pptk_nama: pptkNama,
          pptk_nip: pptkNip,
          sumber_anggaran: sumberAnggaran,
          bidang: profile.bidang,
          actor_id: profile.id,
        },
        useLocal,
      );
      await onDataChanged();
      setFeedback({
        type: 'success',
        text: editingId
          ? 'Data Database Master Kegiatan berhasil diperbarui.'
          : 'Data Database Master Kegiatan baru berhasil disimpan.',
      });
      resetForm();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan data master.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (item: MasterKegiatanDpa) => {
    const ok = window.confirm(
      `Hapus Master Kegiatan "${item.kode_rekening_dpa} - ${item.nama_kegiatan}"?`,
    );
    if (!ok) return;
    setFeedback(null);
    try {
      await deleteMasterKegiatan(item.id, useLocal);
      await onDataChanged();
      if (editingId === item.id) resetForm();
      setFeedback({ type: 'success', text: 'Data Master Kegiatan berhasil dihapus.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus data master.',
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
      const res = await importMasterFromExcel(file, {
        fiscalYear,
        bidang: profile.bidang,
        actorId: profile.id,
        existingMaster: masterKegiatan,
        useLocal,
      });
      await onDataChanged();
      const detailErr = res.errors.length > 0 ? ` Catatan: ${res.errors.slice(0, 2).join(' ')}` : '';
      setFeedback({
        type: res.inserted + res.updated > 0 ? 'success' : 'error',
        text: `Impor Excel Master selesai: ${res.inserted} baru, ${res.updated} diperbarui, ${res.skipped} dilewati.${detailErr}`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengimpor file Excel Master.',
      });
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Tahap 1 */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-[#2B3052] dark:bg-[#1D213B]">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-[#7C3AED] to-[#9333EA] text-white shadow-sm shadow-violet-600/25">
            <Database className="h-5 w-5" />
          </div>
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-violet-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#7C3AED] dark:bg-violet-500/15 dark:text-violet-300">
              LANGKAH 1 DARI 4 · DATABASE MASTER
            </div>
            <h2 className="mt-1 font-display text-lg font-bold text-slate-900 dark:text-white">
              Database Master DPA Kegiatan
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Input No Kode Rekening DPA Kegiatan, Nama Kegiatan, PPTK, NIP PPTK, dan Sumber
              Anggaran sebagai referensi utama LRA, BKU, dan Kuitansi.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void downloadWorkflowTemplateExcel('master')}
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
            onClick={() => onProceedToLra()}
            className="inline-flex items-center gap-2 rounded-xl bg-linear-to-r from-[#06B6D4] to-[#0284C7] px-4 py-2.5 text-xs font-semibold text-white shadow-sm shadow-cyan-600/20 transition-opacity hover:opacity-95"
          >
            <span>Lanjut ke Langkah 2: Input LRA</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Ringkasan KPI */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-[#2B3052] dark:bg-[#1D213B]">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Total Kegiatan DPA</span>
            <Database className="h-4 w-4 text-[#7C3AED]" />
          </div>
          <div className="mt-2 font-display text-2xl font-bold text-slate-900 tabular-nums dark:text-white">
            {masterKegiatan.length}
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Terdaftar pada Tahun Anggaran {fiscalYear}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-[#2B3052] dark:bg-[#1D213B]">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Jumlah PPTK Terdaftar</span>
            <UserCheck className="h-4 w-4 text-[#06B6D4]" />
          </div>
          <div className="mt-2 font-display text-2xl font-bold text-slate-900 tabular-nums dark:text-white">
            {uniquePptkCount}
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Pejabat Pelaksana Teknis Kegiatan
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-[#2B3052] dark:bg-[#1D213B]">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Sumber Anggaran Aktif</span>
            <Wallet className="h-4 w-4 text-emerald-500" />
          </div>
          <div className="mt-2 font-display text-2xl font-bold text-slate-900 tabular-nums dark:text-white">
            {uniqueSumberList.length}
          </div>
          <p className="mt-1 truncate text-[11px] text-slate-500 dark:text-slate-400">
            {uniqueSumberList.length > 0 ? uniqueSumberList.join(', ') : 'Belum ada sumber dana'}
          </p>
        </div>
      </div>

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

      {/* Form Input Database Master */}
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-[#2B3052] dark:bg-[#1D213B]"
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              {editingId ? 'Edit Data Master Kegiatan DPA' : 'Tambah Data Master Kegiatan DPA'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Pastikan kode rekening DPA dan sumber anggaran sesuai dengan dokumen DPA SKPD.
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

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Tahap DPA <span className="text-rose-500">*</span>
            </label>
            <select
              value={tahapDpa}
              onChange={(e) => setTahapDpa(e.target.value)}
              aria-label="Tahap DPA"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs font-semibold text-slate-900 focus:border-[#7C3AED] focus:bg-white dark:focus:bg-[#1D213B] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
            >
              {uniqueTahapList.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Pilih <strong>DPA Perubahan</strong> untuk menambah perubahan tanpa menimpa DPA Murni.
            </p>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
              No Kode Rekening DPA Kegiatan <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              placeholder="Contoh: 02.2.01.0022"
              value={kodeRekeningDpa}
              onChange={(e) => setKodeRekeningDpa(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 font-mono text-xs text-slate-900 focus:border-[#7C3AED] focus:bg-white dark:focus:bg-[#1D213B] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
            />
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

          <div className="lg:col-span-3">
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Nama Kegiatan <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              placeholder="Contoh: Pengadaan Obat, Bahan Habis Pakai, Bahan Medis Habis Pakai..."
              value={namaKegiatan}
              onChange={(e) => setNamaKegiatan(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs text-slate-900 focus:border-[#7C3AED] focus:bg-white dark:focus:bg-[#1D213B] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Nama PPTK <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              placeholder="Contoh: Ida Rosidah, SKM, M.H.Kes"
              value={pptkNama}
              onChange={(e) => setPptkNama(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs text-slate-900 focus:border-[#7C3AED] focus:bg-white dark:focus:bg-[#1D213B] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
            />
          </div>

          <div className="md:col-span-2 lg:col-span-2">
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
              NIP PPTK
            </label>
            <input
              type="text"
              placeholder="Contoh: 198508172 201001 2 008"
              value={pptkNip}
              onChange={(e) => setPptkNip(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 font-mono text-xs text-slate-900 focus:border-[#7C3AED] focus:bg-white dark:focus:bg-[#1D213B] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
            />
          </div>
        </div>

        <div className="mt-5 flex justify-end">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-xl bg-linear-to-r from-[#7C3AED] to-[#9333EA] px-5 py-2.5 text-xs font-semibold text-white shadow-sm shadow-violet-600/25 transition-opacity hover:opacity-95 disabled:opacity-60"
          >
            <Plus className="h-4 w-4" />
            <span>
              {submitting
                ? 'Menyimpan...'
                : editingId
                  ? 'Simpan Perubahan Master'
                  : 'Simpan ke Database Master'}
            </span>
          </button>
        </div>
      </form>

      {/* Tabel Database Master */}
      <div className="rounded-2xl border border-slate-200/80 bg-white shadow-xs dark:border-[#2B3052] dark:bg-[#1D213B]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 p-5 dark:border-[#2B3052]">
          <div>
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              Daftar Database Master Kegiatan ({filteredMaster.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Klik &ldquo;Input LRA&rdquo; pada baris kegiatan untuk menambahkan Kode Rekening Sub
              Kegiatan dan Pagu Anggaran.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Cari kode DPA, kegiatan, PPTK..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-60 rounded-xl border border-slate-200 bg-slate-50/70 py-2 pr-3 pl-8 text-xs text-slate-800 focus:border-[#7C3AED] focus:bg-white dark:focus:bg-[#1D213B] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
              />
            </div>

            <select
              value={filterTahap}
              onChange={(e) => setFilterTahap(e.target.value)}
              aria-label="Filter Tahap DPA"
              className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs font-medium text-slate-700 focus:border-[#7C3AED] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-slate-200"
            >
              <option value="ALL">Semua Tahap DPA</option>
              {uniqueTahapList.map((t) => (
                <option key={t} value={t}>
                  {t}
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
                <th className="px-4 py-3">No Kode Rekening DPA</th>
                <th className="px-4 py-3">Nama Kegiatan</th>
                <th className="px-4 py-3">PPTK &amp; NIP</th>
                <th className="px-4 py-3">Sumber Anggaran</th>
                <th className="px-4 py-3 text-right">Total Pagu LRA</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 dark:divide-[#2B3052]">
              {filteredMaster.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-10 text-center text-xs text-slate-500 dark:text-slate-400"
                  >
                    Belum ada data Database Master Kegiatan. Silakan tambahkan pada formulir di
                    atas.
                  </td>
                </tr>
              ) : (
                filteredMaster.map((item, idx) => {
                  const st = statsByMaster.get(item.id) ?? { subCount: 0, pagu: 0, realisasi: 0 };
                  return (
                    <tr
                      key={item.id}
                      className="transition-colors hover:bg-slate-50/80 dark:hover:bg-white/4"
                    >
                      <td className="px-4 py-3.5 font-medium text-slate-500 tabular-nums dark:text-slate-400">
                        {idx + 1}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="font-mono font-semibold text-[#7C3AED] dark:text-violet-300">
                          {item.kode_rekening_dpa}
                        </div>
                        <span
                          className={`mt-1 inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-bold ${
                            (item.tahap_dpa || 'DPA Murni') === 'DPA Murni'
                              ? 'bg-violet-50 text-[#7C3AED] dark:bg-violet-500/15 dark:text-violet-300'
                              : 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'
                          }`}
                        >
                          {item.tahap_dpa || 'DPA Murni'}
                        </span>
                      </td>
                      <td className="max-w-md px-4 py-3.5 font-medium text-slate-900 dark:text-white">
                        <div>{item.nama_kegiatan}</div>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {st.subCount} Sub Kegiatan di LRA
                        </div>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="font-semibold text-slate-800 dark:text-slate-100">
                          {item.pptk_nama}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {item.pptk_nip ? `NIP. ${item.pptk_nip}` : 'NIP belum diisi'}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span className="inline-flex items-center rounded-lg bg-cyan-50 px-2.5 py-1 text-[11px] font-semibold text-cyan-700 dark:bg-cyan-500/15 dark:text-cyan-300">
                          {item.sumber_anggaran}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right font-semibold text-slate-900 tabular-nums whitespace-nowrap dark:text-white">
                        <div>{formatRupiah(st.pagu)}</div>
                        {st.realisasi > 0 && (
                          <div className="text-[11px] font-normal text-emerald-600 dark:text-emerald-400">
                            Cair: {formatRupiah(st.realisasi)}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleCloneToDpaPerubahan(item)}
                            title="Salin data ini ke formulir sebagai DPA Perubahan tanpa menimpa DPA sebelumnya"
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 text-[11px] font-semibold text-amber-700 hover:bg-amber-100 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300"
                          >
                            <Plus className="h-3 w-3" />
                            <span>DPA Perubahan</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onProceedToLra(item.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-violet-50 px-2.5 py-1.5 text-[11px] font-semibold text-[#7C3AED] hover:bg-violet-100 dark:bg-violet-500/15 dark:text-violet-300 dark:hover:bg-violet-500/25"
                          >
                            <span>Input LRA</span>
                            <ArrowRight className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleEdit(item)}
                            aria-label="Edit Master Kegiatan"
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-[#2B3052] dark:text-slate-300 dark:hover:bg-white/10"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(item)}
                            aria-label="Hapus Master Kegiatan"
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
