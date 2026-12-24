export type JenisPembayaranBku = 'LS' | 'GU' | 'UP/GU';

export const BULAN_INDONESIA = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

export type BulanKegiatan = (typeof BULAN_INDONESIA)[number];

export const TAHAP_DPA_OPTIONS = [
  'DPA Murni',
  'DPA Perubahan',
  'DPA Perubahan 2',
] as const;

export type TahapDpa = (typeof TAHAP_DPA_OPTIONS)[number] | string;

/**
 * LANGKAH 1: Database Master Kegiatan DPA
 * Berisi: Tahap DPA (DPA Murni / DPA Perubahan), No Kode Rekening DPA Kegiatan,
 * Nama Kegiatan, PPTK, dan NIP PPTK.
 */
export interface MasterKegiatanDpa {
  id: string;
  fiscal_year: number;
  tahap_dpa: string;
  kode_rekening_dpa: string;
  nama_kegiatan: string;
  pptk_nama: string;
  pptk_nip: string;
  sumber_anggaran?: string;
  bidang: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * LANGKAH 2: Laporan Realisasi Anggaran (LRA)
 * Berisi: Kode Rekening Kegiatan (dari Master), Sumber Anggaran,
 * Kode Rekening Sub Kegiatan, Nama Uraian Kegiatan, dan Pagu Anggaran.
 */
export interface LraRekeningItem {
  id: string;
  fiscal_year: number;
  master_kegiatan_id: string;
  kode_rekening_kegiatan: string;
  sumber_anggaran: string;
  kode_rekening_sub_kegiatan: string;
  uraian_kegiatan: string;
  pagu_anggaran: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * LANGKAH 3: Buku Kas Umum (BKU)
 * Berisi: Tanggal Pembuatan LS, No LS (dari SIPD), Bulan Kegiatan,
 * Jenis Pembayaran (LS, GU, UP/GU), No SP2D, Kode Rekening DPA Kegiatan,
 * Kode Rekening Sub Kegiatan -> otomatis tarik Uraian Sub Kegiatan,
 * Pagu Anggaran terkait, Anggaran yang Dicairkan, Saldo Kode Rekening terkait.
 */
export interface BkuTransaksiItem {
  id: string;
  no_urut: number;
  fiscal_year: number;
  tanggal_ls: string; // YYYY-MM-DD
  no_ls_sipd: string;
  bulan_kegiatan: BulanKegiatan;
  jenis_pembayaran: JenisPembayaranBku;
  no_sp2d: string;
  master_kegiatan_id: string;
  kode_rekening_dpa: string;
  lra_item_id: string;
  kode_rekening_sub_kegiatan: string;
  uraian_sub_kegiatan: string;
  pagu_anggaran: number;
  anggaran_dicairkan: number;
  saldo_kode_rekening: number;
  catatan: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * LANGKAH 4: Data Isian Kuitansi (Pejabat diketik manual setiap membuat kuitansi)
 */
export interface KuitansiFormValues {
  no_kw: string;
  no_keg: string;
  instansi_header: string;
  instansi_alamat: string;
  sudah_terima_dari: string;
  terbilang_custom: string;
  untuk_pembayaran: string;
  nominal: number;
  kota_tanggal: string;
  tanggal_kuitansi: string; // DD/MM/YYYY
  // PPK SKPD (Verifikator kanan atas)
  ppk_skpd_nama: string;
  ppk_skpd_nip: string;
  tampilkan_verifikasi_ppk: boolean;
  // Kuasa Pengguna Anggaran (KPA)
  kpa_jabatan: string;
  kpa_nama: string;
  kpa_nip: string;
  // PPTK
  pptk_jabatan: string;
  pptk_nama: string;
  pptk_nip: string;
  // BPP
  bpp_jabatan: string;
  bpp_nama: string;
  bpp_nip: string;
  // Penerima
  penerima_nama: string;
  penerima_identitas: string;
}

export interface WorkflowSnapshot {
  masterKegiatan: MasterKegiatanDpa[];
  lraItems: LraRekeningItem[];
  bkuItems: BkuTransaksiItem[];
}
