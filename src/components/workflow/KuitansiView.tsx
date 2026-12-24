import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Eraser,
  FileText,
  Printer,
  Upload,
  UserCheck,
} from 'lucide-react';
import { formatRupiah } from '../../lib/format.ts';
import {
  formatAngkaTitik,
  formatTanggalGarisMiring,
  formatTerbilangKuitansi,
} from '../../lib/terbilang.ts';
import type {
  BkuTransaksiItem,
  KuitansiFormValues,
  LraRekeningItem,
  MasterKegiatanDpa,
} from '../../types/workflow.ts';

interface KuitansiViewProps {
  selectedBkuId?: string | null;
  masterKegiatan: MasterKegiatanDpa[];
  lraItems: LraRekeningItem[];
  bkuItems: BkuTransaksiItem[];
  onSelectBkuId: (bkuId: string) => void;
  onBackToBku: () => void;
}

function buildEmptySignatories(): Pick<
  KuitansiFormValues,
  | 'kota_tanggal'
  | 'ppk_skpd_nama'
  | 'ppk_skpd_nip'
  | 'tampilkan_verifikasi_ppk'
  | 'kpa_jabatan'
  | 'kpa_nama'
  | 'kpa_nip'
  | 'pptk_jabatan'
  | 'pptk_nama'
  | 'pptk_nip'
  | 'bpp_jabatan'
  | 'bpp_nama'
  | 'bpp_nip'
  | 'penerima_nama'
  | 'penerima_identitas'
> {
  return {
    kota_tanggal: '',
    ppk_skpd_nama: '',
    ppk_skpd_nip: '',
    tampilkan_verifikasi_ppk: true,
    kpa_jabatan: 'Kuasa Pengguna Anggaran',
    kpa_nama: '',
    kpa_nip: '',
    pptk_jabatan: 'PPTK',
    pptk_nama: '',
    pptk_nip: '',
    bpp_jabatan: '',
    bpp_nama: '',
    bpp_nip: '',
    penerima_nama: '',
    penerima_identitas: '',
  };
}

function LambangDaerahMonokromSvg() {
  return (
    <svg
      viewBox="0 0 64 64"
      className="h-11 w-11 -rotate-90 text-slate-900"
      fill="none"
      aria-label="Lambang Daerah"
    >
      {/* Perisai Lambang Daerah Bergaya Monokrom Resmi */}
      <path
        d="M12 10 H52 V32 C52 46 32 56 32 56 C32 56 12 46 12 32 Z"
        stroke="currentColor"
        strokeWidth="3"
        fill="#F8FAFC"
      />
      <path
        d="M16 14 H48 V31 C48 42 32 51 32 51 C32 51 16 42 16 31 Z"
        stroke="currentColor"
        strokeWidth="1.4"
        fill="none"
      />
      {/* Bintang di tengah atas */}
      <polygon
        points="32,18 34.2,23 39.6,23.4 35.4,26.9 36.8,32.2 32,29.3 27.2,32.2 28.6,26.9 24.4,23.4 29.8,23"
        fill="currentColor"
      />
      {/* Pita bawah */}
      <path
        d="M18 39 Q32 45 46 39"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M22 44 Q32 48 42 44"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function KuitansiView({
  selectedBkuId,
  masterKegiatan,
  lraItems,
  bkuItems,
  onSelectBkuId,
  onBackToBku,
}: KuitansiViewProps) {
  const activeBku = useMemo(() => {
    if (bkuItems.length === 0) return null;
    if (selectedBkuId) {
      const found = bkuItems.find((b) => b.id === selectedBkuId);
      if (found) return found;
    }
    return bkuItems[bkuItems.length - 1];
  }, [bkuItems, selectedBkuId]);

  const masterById = useMemo(
    () => new Map(masterKegiatan.map((m) => [m.id, m])),
    [masterKegiatan],
  );
  const lraById = useMemo(() => new Map(lraItems.map((l) => [l.id, l])), [lraItems]);

  const activeMaster = activeBku ? masterById.get(activeBku.master_kegiatan_id) ?? null : null;
  const activeLra = activeBku ? lraById.get(activeBku.lra_item_id) ?? null : null;

  const [customLogoUrl, setCustomLogoUrl] = useState<string | null>(null);
  const [form, setForm] = useState<KuitansiFormValues>(() => ({
    no_kw: '',
    no_keg: '',
    instansi_header: 'DINAS KESEHATAN KOTA SUKABUMI',
    instansi_alamat: 'Jalan Suryakencana No. 45 Telp/Fax (0266) 221213 – Sukabumi 43114',
    sudah_terima_dari:
      'Bendahara Pengeluaran Pembantu Bidang Sumber Daya Kesehatan, Dinas Kesehatan Kota Sukabumi Th 2026',
    terbilang_custom: '',
    untuk_pembayaran: '',
    nominal: 0,
    tanggal_kuitansi: '',
    ...buildEmptySignatories(),
  }));

  // Setiap kali transaksi BKU dipilih/diganti:
  // - Tarik data transaksi (No KW, No Keg, Terbilang, Untuk, Nominal, Tanggal) secara otomatis
  // - Isi template "Sudah Terima dari" otomatis agar tidak perlu diketik ulang
  // - Kosongkan seluruh pejabat penandatangan agar selalu diketik manual setiap membuat kuitansi
  useEffect(() => {
    if (!activeBku) return;

    const sumber = activeMaster?.sumber_anggaran?.trim() ?? '';
    const kodeDpa = activeBku.kode_rekening_dpa.trim();
    const kodeSub = activeBku.kode_rekening_sub_kegiatan.trim();
    const composedNoKeg = sumber ? `${kodeDpa}_${sumber}.${kodeSub}` : `${kodeDpa}.${kodeSub}`;

    const uraianSub =
      activeLra?.uraian_kegiatan?.trim() || activeBku.uraian_sub_kegiatan.trim();
    const namaKeg = activeMaster?.nama_kegiatan?.trim() ?? '';
    const composedUntuk = namaKeg
      ? `${uraianSub} dalam rangka sub kegiatan ${namaKeg}`
      : uraianSub;

    const bidangText = activeMaster?.bidang?.trim() || 'Bidang Sumber Daya Kesehatan';
    const tahunAnggaran = activeBku.fiscal_year || 2026;
    const templateSudahTerima = `Bendahara Pengeluaran Pembantu ${bidangText}, Dinas Kesehatan Kota Sukabumi Th ${tahunAnggaran}`;

    setForm((prev) => ({
      ...prev,
      no_kw: activeBku.no_ls_sipd || activeBku.no_sp2d || '',
      no_keg: composedNoKeg,
      sudah_terima_dari: templateSudahTerima,
      terbilang_custom: formatTerbilangKuitansi(activeBku.anggaran_dicairkan),
      untuk_pembayaran: composedUntuk,
      nominal: activeBku.anggaran_dicairkan,
      tanggal_kuitansi: formatTanggalGarisMiring(activeBku.tanggal_ls),
      ...buildEmptySignatories(),
    }));
  }, [activeBku, activeMaster, activeLra]);

  const currentIndex = useMemo(() => {
    if (!activeBku) return -1;
    return bkuItems.findIndex((b) => b.id === activeBku.id);
  }, [bkuItems, activeBku]);

  const handleClearPejabat = () => {
    setForm((prev) => ({
      ...prev,
      ...buildEmptySignatories(),
    }));
  };

  const handleFillPptkFromMaster = () => {
    if (!activeMaster) return;
    setForm((prev) => ({
      ...prev,
      pptk_nama: activeMaster.pptk_nama,
      pptk_nip: activeMaster.pptk_nip,
    }));
  };

  const handleLogoUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCustomLogoUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handlePrint = () => {
    window.print();
  };

  if (bkuItems.length === 0 || !activeBku) {
    return (
      <div className="rounded-2xl border border-slate-200/80 bg-white p-10 text-center shadow-xs dark:border-[#2B3052] dark:bg-[#1D213B]">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-50 text-[#7C3AED] dark:bg-violet-500/15 dark:text-violet-300">
          <FileText className="h-6 w-6" />
        </div>
        <h2 className="mt-4 font-display text-lg font-bold text-slate-900 dark:text-white">
          Belum Ada Transaksi BKU untuk Dicetak Kuitansi
        </h2>
        <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          Kuitansi dihasilkan secara otomatis berdasarkan transaksi belanja per Kode Rekening Sub
          Kegiatan yang sudah diinput pada menu Buku Kas Umum (BKU).
        </p>
        <button
          type="button"
          onClick={onBackToBku}
          className="mt-5 inline-flex items-center gap-2 rounded-xl bg-linear-to-r from-[#7C3AED] to-[#9333EA] px-5 py-2.5 text-xs font-semibold text-white shadow-sm"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Ke Menu Buku Kas Umum (BKU)</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Toolbar Pemilihan Transaksi & Tombol PRINT (Disembunyikan saat Cetak) */}
      <div className="no-print flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-[#2B3052] dark:bg-[#1D213B]">
        <div className="flex items-start gap-3.5">
          <button
            type="button"
            onClick={onBackToBku}
            className="mt-0.5 rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 dark:border-[#2B3052] dark:text-slate-300 dark:hover:bg-white/5"
            title="Kembali ke BKU"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
              LANGKAH 4 DARI 4 · CETAK KUITANSI BELANJA
            </div>
            <h2 className="mt-1 font-display text-lg font-bold text-slate-900 dark:text-white">
              Generator Kuitansi per Kode Rekening Sub Kegiatan
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Pilih nomor transaksi BKU, ketik manual pejabat penandatangan di panel bawah, lalu
              klik tombol hijau <strong>PRINT</strong>.
            </p>
          </div>
        </div>

        {/* Pemilih Transaksi BKU + Tombol PRINT Hijau Bergaya Excel */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-1.5 dark:border-[#2B3052] dark:bg-[#15182D]">
            <button
              type="button"
              disabled={currentIndex <= 0}
              onClick={() => {
                if (currentIndex > 0) onSelectBkuId(bkuItems[currentIndex - 1].id);
              }}
              aria-label="Transaksi Sebelumnya"
              className="rounded-lg p-1.5 text-slate-600 hover:bg-white disabled:opacity-35 dark:text-slate-300 dark:hover:bg-[#1D213B]"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            <span className="rounded-md bg-amber-600 px-2.5 py-1 font-mono text-xs font-bold text-white tabular-nums">
              #{activeBku.no_urut}
            </span>

            <select
              value={activeBku.id}
              onChange={(e) => onSelectBkuId(e.target.value)}
              aria-label="Pilih Transaksi BKU"
              className="max-w-[280px] rounded-lg bg-transparent px-2 py-1 text-xs font-semibold text-slate-900 focus:outline-none dark:text-white"
            >
              {bkuItems.map((b) => (
                <option
                  key={b.id}
                  value={b.id}
                  className="bg-white text-slate-900 dark:bg-[#1D213B] dark:text-white"
                >
                  #{b.no_urut} · {b.kode_rekening_sub_kegiatan} · {b.uraian_sub_kegiatan} (
                  {formatRupiah(b.anggaran_dicairkan)})
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={currentIndex >= bkuItems.length - 1}
              onClick={() => {
                if (currentIndex < bkuItems.length - 1) {
                  onSelectBkuId(bkuItems[currentIndex + 1].id);
                }
              }}
              aria-label="Transaksi Berikutnya"
              className="rounded-lg p-1.5 text-slate-600 hover:bg-white disabled:opacity-35 dark:text-slate-300 dark:hover:bg-[#1D213B]"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-2.5 rounded-2xl bg-[#65A34E] px-7 py-3 font-display text-sm font-extrabold tracking-widest text-white uppercase shadow-md shadow-emerald-900/20 transition-all hover:bg-[#568E41] active:scale-[0.99]"
          >
            <Printer className="h-4 w-4" />
            <span>PRINT</span>
          </button>
        </div>
      </div>

      {/* Panel Ketik Manual Pejabat Penandatangan & Rincian Kuitansi (Disembunyikan saat Cetak) */}
      <div className="no-print rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-[#2B3052] dark:bg-[#1D213B]">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-3.5 dark:border-[#2B3052]">
          <div>
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              Isian Manual Pejabat Penandatangan &amp; Keterangan Kuitansi
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Seluruh kolom pejabat penandatangan dikosongkan setiap membuat kuitansi agar dapat
              diketik manual sesuai kebutuhan.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeMaster && (
              <button
                type="button"
                onClick={handleFillPptkFromMaster}
                className="inline-flex items-center gap-1.5 rounded-lg border border-violet-200 bg-violet-50 px-3 py-1.5 text-xs font-semibold text-[#7C3AED] hover:bg-violet-100 dark:border-violet-500/30 dark:bg-violet-500/15 dark:text-violet-300"
              >
                <UserCheck className="h-3.5 w-3.5" />
                <span>Isi PPTK dari Master ({activeMaster.pptk_nama})</span>
              </button>
            )}

            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-[#2B3052] dark:text-slate-300 dark:hover:bg-white/5">
              <Upload className="h-3.5 w-3.5" />
              <span>Logo Kiri</span>
              <input
                type="file"
                accept="image/*"
                onChange={handleLogoUpload}
                className="hidden"
              />
            </label>

            <button
              type="button"
              onClick={handleClearPejabat}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50/70 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300"
            >
              <Eraser className="h-3.5 w-3.5" />
              <span>Kosongkan Semua Pejabat</span>
            </button>
          </div>
        </div>

        {/* Baris 1: Identitas Kuitansi & Penerimaan */}
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 lg:grid-cols-4">
          <div className="lg:col-span-2">
            <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              Sudah Terima dari (Template Otomatis, Dapat Diedit)
            </label>
            <input
              type="text"
              placeholder="Contoh: Bendahara Pengeluaran Pembantu Bidang SDK, Dinas Kesehatan Kota Sukabumi Th 2026"
              value={form.sudah_terima_dari}
              onChange={(e) => setForm((p) => ({ ...p, sudah_terima_dari: e.target.value }))}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-slate-900 focus:border-[#7C3AED] focus:bg-white dark:focus:bg-[#1D213B] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              Kota Penandatanganan
            </label>
            <input
              type="text"
              placeholder="Contoh: Sukabumi"
              value={form.kota_tanggal}
              onChange={(e) => setForm((p) => ({ ...p, kota_tanggal: e.target.value }))}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-slate-900 focus:border-[#7C3AED] focus:bg-white dark:focus:bg-[#1D213B] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              Tanggal Kuitansi (DD/MM/YYYY)
            </label>
            <input
              type="text"
              placeholder="Contoh: 24/07/2026"
              value={form.tanggal_kuitansi}
              onChange={(e) => setForm((p) => ({ ...p, tanggal_kuitansi: e.target.value }))}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 font-mono text-xs text-slate-900 focus:border-[#7C3AED] focus:bg-white dark:focus:bg-[#1D213B] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              No KW (Otomatis dari No LS SIPD)
            </label>
            <input
              type="text"
              value={form.no_kw}
              onChange={(e) => setForm((p) => ({ ...p, no_kw: e.target.value }))}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 font-mono text-xs text-slate-900 focus:border-[#7C3AED] focus:bg-white dark:focus:bg-[#1D213B] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              No Keg (Otomatis DPA + Sumber + Sub)
            </label>
            <input
              type="text"
              value={form.no_keg}
              onChange={(e) => setForm((p) => ({ ...p, no_keg: e.target.value }))}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 font-mono text-xs text-slate-900 focus:border-[#7C3AED] focus:bg-white dark:focus:bg-[#1D213B] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
            />
          </div>

          <div className="lg:col-span-2">
            <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              Untuk Pembayaran (Otomatis Uraian Sub Kegiatan + Kegiatan DPA)
            </label>
            <input
              type="text"
              value={form.untuk_pembayaran}
              onChange={(e) => setForm((p) => ({ ...p, untuk_pembayaran: e.target.value }))}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-slate-900 focus:border-[#7C3AED] focus:bg-white dark:focus:bg-[#1D213B] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
            />
          </div>
        </div>

        {/* Baris 2: 5 Blok Pejabat Penandatangan (Kosong Default -> Ketik Manual) */}
        <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
          {/* 1. PPK SKPD Verifikator */}
          <div className="rounded-xl border border-blue-200/80 bg-blue-50/40 p-3 dark:border-blue-500/25 dark:bg-blue-500/5">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-bold text-blue-800 dark:text-blue-300">
                Verifikasi PPK SKPD
              </span>
              <input
                type="checkbox"
                checked={form.tampilkan_verifikasi_ppk}
                onChange={(e) =>
                  setForm((p) => ({ ...p, tampilkan_verifikasi_ppk: e.target.checked }))
                }
                title="Tampilkan blok verifikasi PPK SKPD"
              />
            </div>
            <input
              type="text"
              placeholder="Nama PPK SKPD..."
              value={form.ppk_skpd_nama}
              onChange={(e) => setForm((p) => ({ ...p, ppk_skpd_nama: e.target.value }))}
              className="mb-2 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
            />
            <input
              type="text"
              placeholder="NIP PPK SKPD..."
              value={form.ppk_skpd_nip}
              onChange={(e) => setForm((p) => ({ ...p, ppk_skpd_nip: e.target.value }))}
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
            />
          </div>

          {/* 2. Kuasa Pengguna Anggaran (KPA) */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 dark:border-[#2B3052] dark:bg-[#15182D]/60">
            <div className="mb-2 text-[11px] font-bold text-slate-700 dark:text-slate-200">
              Menyetujui (KPA / PA)
            </div>
            <input
              type="text"
              placeholder="Jabatan (Kuasa Pengguna Anggaran)"
              value={form.kpa_jabatan}
              onChange={(e) => setForm((p) => ({ ...p, kpa_jabatan: e.target.value }))}
              className="mb-1.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-700 focus:border-[#7C3AED] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-slate-200"
            />
            <input
              type="text"
              placeholder="Nama KPA..."
              value={form.kpa_nama}
              onChange={(e) => setForm((p) => ({ ...p, kpa_nama: e.target.value }))}
              className="mb-1.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#7C3AED] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
            />
            <input
              type="text"
              placeholder="NIP KPA..."
              value={form.kpa_nip}
              onChange={(e) => setForm((p) => ({ ...p, kpa_nip: e.target.value }))}
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-[#7C3AED] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
            />
          </div>

          {/* 3. PPTK */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 dark:border-[#2B3052] dark:bg-[#15182D]/60">
            <div className="mb-2 text-[11px] font-bold text-slate-700 dark:text-slate-200">
              Mengetahui (PPTK)
            </div>
            <input
              type="text"
              placeholder="Jabatan (PPTK)"
              value={form.pptk_jabatan}
              onChange={(e) => setForm((p) => ({ ...p, pptk_jabatan: e.target.value }))}
              className="mb-1.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-700 focus:border-[#7C3AED] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-slate-200"
            />
            <input
              type="text"
              placeholder="Nama PPTK..."
              value={form.pptk_nama}
              onChange={(e) => setForm((p) => ({ ...p, pptk_nama: e.target.value }))}
              className="mb-1.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#7C3AED] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
            />
            <input
              type="text"
              placeholder="NIP PPTK..."
              value={form.pptk_nip}
              onChange={(e) => setForm((p) => ({ ...p, pptk_nip: e.target.value }))}
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-[#7C3AED] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
            />
          </div>

          {/* 4. BPP */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 dark:border-[#2B3052] dark:bg-[#15182D]/60">
            <div className="mb-2 text-[11px] font-bold text-slate-700 dark:text-slate-200">
              Yang Membayarkan (BPP)
            </div>
            <input
              type="text"
              placeholder="Jabatan (mis. BPP Bidang SDK)"
              value={form.bpp_jabatan}
              onChange={(e) => setForm((p) => ({ ...p, bpp_jabatan: e.target.value }))}
              className="mb-1.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-700 focus:border-[#7C3AED] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-slate-200"
            />
            <input
              type="text"
              placeholder="Nama BPP..."
              value={form.bpp_nama}
              onChange={(e) => setForm((p) => ({ ...p, bpp_nama: e.target.value }))}
              className="mb-1.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#7C3AED] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
            />
            <input
              type="text"
              placeholder="NIP BPP..."
              value={form.bpp_nip}
              onChange={(e) => setForm((p) => ({ ...p, bpp_nip: e.target.value }))}
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-[#7C3AED] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
            />
          </div>

          {/* 5. Yang Menerima */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 dark:border-[#2B3052] dark:bg-[#15182D]/60">
            <div className="mb-2 text-[11px] font-bold text-slate-700 dark:text-slate-200">
              Yang Menerima
            </div>
            <input
              type="text"
              placeholder="Nama Penerima (opsional)..."
              value={form.penerima_nama}
              onChange={(e) => setForm((p) => ({ ...p, penerima_nama: e.target.value }))}
              className="mb-1.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#7C3AED] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
            />
            <input
              type="text"
              placeholder="NIP / Jabatan Penerima..."
              value={form.penerima_identitas}
              onChange={(e) => setForm((p) => ({ ...p, penerima_identitas: e.target.value }))}
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-[#7C3AED] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-white"
            />
          </div>
        </div>

        {/* Pengaturan Kop Vertikal Kiri */}
        <div className="mt-3.5 grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Kop Samping Kiri — Nama Instansi
            </label>
            <input
              type="text"
              value={form.instansi_header}
              onChange={(e) => setForm((p) => ({ ...p, instansi_header: e.target.value }))}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-1.5 text-xs text-slate-800 focus:border-[#7C3AED] focus:bg-white dark:focus:bg-[#1D213B] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-slate-200"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Kop Samping Kiri — Alamat Instansi
            </label>
            <input
              type="text"
              value={form.instansi_alamat}
              onChange={(e) => setForm((p) => ({ ...p, instansi_alamat: e.target.value }))}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-1.5 text-xs text-slate-800 focus:border-[#7C3AED] focus:bg-white dark:focus:bg-[#1D213B] focus:outline-none dark:border-[#2B3052] dark:bg-[#15182D] dark:text-slate-200"
            />
          </div>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* LEMBAR KUITANSI RESMI (REPLIKA PRESISI FORMAT UNGGAHAN EXCEL)         */}
      {/* ===================================================================== */}
      <div className="overflow-x-auto rounded-2xl border border-slate-200/80 bg-slate-200/60 p-4 sm:p-6 dark:border-[#2B3052] dark:bg-[#0E1020] print:overflow-visible print:border-0 print:bg-transparent print:p-0">
        <div
          id="kuitansi-print-sheet"
          className="mx-auto w-full min-w-[780px] max-w-[940px] border-[1.5px] border-black bg-white text-black shadow-xl print:mx-0 print:w-full print:min-w-0 print:max-w-none print:shadow-none"
          style={{
            fontFamily: 'Cambria, "Times New Roman", Times, Georgia, serif',
          }}
        >
          <div className="flex min-h-[470px] items-stretch">
            {/* STRIP VERTIKAL KIRI (INSTANSI + GARIS GANDA + LOGO BAWAH) */}
            <div
              className="flex w-[60px] shrink-0 flex-col justify-between bg-white"
              style={{ borderRight: '3.5px double #000000' }}
            >
              <div className="flex flex-1 items-center justify-center px-1 py-3">
                <div
                  className="flex flex-col items-center justify-center gap-0.5 text-center leading-tight whitespace-nowrap"
                  style={{
                    writingMode: 'vertical-rl',
                    transform: 'rotate(180deg)',
                  }}
                >
                  <div className="text-[13.5px] font-bold tracking-wide text-black uppercase">
                    {form.instansi_header}
                  </div>
                  <div className="text-[9.5px] font-normal text-black">
                    {form.instansi_alamat}
                  </div>
                </div>
              </div>

              <div className="flex h-[68px] shrink-0 items-center justify-center border-t-[1.5px] border-black p-1.5">
                {customLogoUrl ? (
                  <img
                    src={customLogoUrl}
                    alt="Logo Instansi"
                    className="h-12 w-12 -rotate-90 object-contain grayscale"
                  />
                ) : (
                  <LambangDaerahMonokromSvg />
                )}
              </div>
            </div>

            {/* ISI UTAMA KUITANSI */}
            <div className="flex flex-1 flex-col justify-between px-5 pt-3.5 pb-4">
              {/* BAGIAN ATAS: NO KW / NO KEG | KWITANSI | TELAH DIVERIFIKASI PPK SKPD */}
              <div className=" relative grid grid-cols-12 items-start gap-2">
                {/* Kiri Atas: No KW & No Keg */}
                <div className="col-span-5 space-y-1 pt-0.5 text-[11px] leading-tight">
                  <div className="flex items-baseline gap-1.5">
                    <span className="w-[46px] shrink-0 font-normal">No KW</span>
                    <span className="shrink-0">:</span>
                    <span className="font-normal break-all italic">{form.no_kw}</span>
                  </div>
                  <div className="flex items-baseline gap-1.5">
                    <span className="w-[46px] shrink-0 font-normal">No Keg</span>
                    <span className="shrink-0">:</span>
                    <span className="font-bold break-all italic">{form.no_keg}</span>
                  </div>
                </div>

                {/* Tengah Atas: Judul KWITANSI */}
                <div className="col-span-3 pt-1 text-center">
                  <h1 className="text-[24px] font-bold tracking-wide text-black underline decoration-[1.8px] underline-offset-4">
                    KWITANSI
                  </h1>
                </div>

                {/* Kanan Atas: Stempel Verifikasi PPK SKPD (Tinta Biru) */}
                <div className="col-span-4 text-center">
                  {form.tampilkan_verifikasi_ppk && (
                    <div className="inline-block min-w-[185px] text-center text-[11px] leading-snug text-[#1E40AF]">
                      <div className="font-bold">Telah diverifikasi</div>
                      <div className="font-bold">PPK SKPD</div>
                      <div className="h-9" />
                      {form.ppk_skpd_nama ? (
                        <div className="font-semibold underline decoration-[#1E40AF] underline-offset-2">
                          {form.ppk_skpd_nama}
                        </div>
                      ) : (
                        <div className="mx-auto h-4 w-36 border-b border-dashed border-blue-300 print:border-transparent" />
                      )}
                      {form.ppk_skpd_nip && (
                        <div className="mt-0.5 text-[10.5px]">NIP. {form.ppk_skpd_nip}</div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* BAGIAN TENGAH: SUDAH TERIMA DARI, TERBILANG (JAJAR GENJANG), UNTUK */}
              <div className="mt-3 space-y-2.5 text-[12px]">
                {/* Baris Sudah Terima dari */}
                <div className="flex items-baseline">
                  <div className="w-[116px] shrink-0">Sudah Terima dari</div>
                  <div className="w-3.5 shrink-0">:</div>
                  <div className="min-h-[18px] flex-1 italic">
                    {form.sudah_terima_dari || (
                      <span className="text-slate-300 print:hidden">
                        (Ketik manual pada kolom &ldquo;Sudah Terima dari&rdquo; di atas)
                      </span>
                    )}
                  </div>
                </div>

                {/* Baris Terbilang dalam Kotak Jajar Genjang Miring */}
                <div className="flex items-center">
                  <div className="w-[116px] shrink-0">Terbilang</div>
                  <div className="w-3.5 shrink-0">:</div>
                  <div className="flex-1 pr-6 pl-2">
                    <div
                      className="border-[1.25px] border-black bg-white px-5 py-2"
                      style={{ transform: 'skewX(-16deg)' }}
                    >
                      <div
                        className="text-[11.5px] leading-snug font-bold italic"
                        style={{ transform: 'skewX(16deg)' }}
                      >
                        {form.terbilang_custom}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Baris Untuk */}
                <div className="flex items-start pt-0.5">
                  <div className="w-[116px] shrink-0">Untuk</div>
                  <div className="w-3.5 shrink-0">:</div>
                  <div className="flex-1 pr-4 leading-relaxed">{form.untuk_pembayaran}</div>
                </div>
              </div>

              {/* BARIS NOMINAL RP (KOTAK JAJAR GENJANG KIRI) & TEMPAT/TANGGAL (KANAN) */}
              <div className="mt-3 flex items-end justify-between pr-4">
                {/* Kotak Jajar Genjang Rp */}
                <div className="pl-2">
                  <div
                    className="min-w-[190px] border-x-[1.5px] border-t-[3px] border-b-[3px] border-double border-black bg-white px-5 py-1.5"
                    style={{ transform: 'skewX(-18deg)' }}
                  >
                    <div
                      className="flex items-center justify-between gap-5 text-[14px] font-bold italic tabular-nums"
                      style={{ transform: 'skewX(18deg)' }}
                    >
                      <span>Rp</span>
                      <span>{formatAngkaTitik(form.nominal)}</span>
                    </div>
                  </div>
                </div>

                {/* Kota & Tanggal di atas Yang Menerima */}
                <div className="w-[24%] text-center text-[12px]">
                  <div className="inline-flex items-center justify-center gap-2.5">
                    <span>
                      {form.kota_tanggal ? (
                        form.kota_tanggal.endsWith(',')
                          ? form.kota_tanggal
                          : `${form.kota_tanggal},`
                      ) : (
                        <span className="text-slate-300 print:hidden">............,</span>
                      )}
                    </span>
                    <span className="tabular-nums">{form.tanggal_kuitansi}</span>
                  </div>
                </div>
              </div>

              {/* BAGIAN BAWAH: 4 KOLOM TANDA TANGAN PEJABAT & PENERIMA (JARAK RAPAT KE NOMINAL, RUANG LUAS UNTUK MATERAI) */}
              <div className="mt-1 grid grid-cols-4 gap-2 text-center text-[11.5px] leading-snug">
                {/* Kolom 1: Menyetujui KPA */}
                <div className="flex flex-col justify-between">
                  <div>
                    <div>Menyetujui:</div>
                    <div>
                      {form.kpa_jabatan ? `${form.kpa_jabatan},` : 'Kuasa Pengguna Anggaran,'}
                    </div>
                  </div>
                  <div className="mt-24">
                    {form.kpa_nama ? (
                      <div className="font-bold underline decoration-black underline-offset-2">
                        {form.kpa_nama}
                      </div>
                    ) : (
                      <div className="mx-auto h-4 w-36 border-b border-dashed border-slate-300 print:border-transparent" />
                    )}
                    <div className="mt-0.5 text-[11px]">
                      {form.kpa_nip ? `NIP. ${form.kpa_nip}` : 'NIP.'}
                    </div>
                  </div>
                </div>

                {/* Kolom 2: Mengetahui PPTK */}
                <div className="flex flex-col justify-between">
                  <div>
                    <div>Mengetahui:</div>
                    <div>{form.pptk_jabatan ? `${form.pptk_jabatan},` : 'PPTK,'}</div>
                  </div>
                  <div className="mt-24">
                    {form.pptk_nama ? (
                      <div className="font-bold underline decoration-black underline-offset-2">
                        {form.pptk_nama}
                      </div>
                    ) : (
                      <div className="mx-auto h-4 w-36 border-b border-dashed border-slate-300 print:border-transparent" />
                    )}
                    <div className="mt-0.5 text-[11px]">
                      {form.pptk_nip ? `NIP. ${form.pptk_nip}` : 'NIP.'}
                    </div>
                  </div>
                </div>

                {/* Kolom 3: Yang membayarkan BPP */}
                <div className="flex flex-col justify-between">
                  <div>
                    <div>Yang membayarkan:</div>
                    <div>{form.bpp_jabatan ? `${form.bpp_jabatan},` : 'BPP Bidang SDK,'}</div>
                  </div>
                  <div className="mt-24">
                    {form.bpp_nama ? (
                      <div className="font-bold underline decoration-black underline-offset-2">
                        {form.bpp_nama}
                      </div>
                    ) : (
                      <div className="mx-auto h-4 w-36 border-b border-dashed border-slate-300 print:border-transparent" />
                    )}
                    <div className="mt-0.5 text-[11px]">
                      {form.bpp_nip ? `NIP. ${form.bpp_nip}` : 'NIP.'}
                    </div>
                  </div>
                </div>

                {/* Kolom 4: Yang Menerima */}
                <div className="flex flex-col justify-between">
                  <div>
                    <div className="invisible select-none" aria-hidden="true">
                      &nbsp;
                    </div>
                    <div>Yang Menerima,</div>
                  </div>
                  <div className="mt-24">
                    {form.penerima_nama ? (
                      <div className="font-bold underline decoration-black underline-offset-2">
                        {form.penerima_nama}
                      </div>
                    ) : (
                      <div className="mx-auto h-4 w-36 border-b border-dashed border-slate-300 print:border-transparent" />
                    )}
                    <div className="mt-0.5 text-[11px]">
                      {form.penerima_identitas ? `NIP. ${form.penerima_identitas.replace(/^NIP\.?\s*/i, '')}` : 'NIP.'}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
