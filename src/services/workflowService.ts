import ExcelJS from 'exceljs';
import { supabase } from '../lib/supabase.ts';
import type {
  BkuTransaksiItem,
  BulanKegiatan,
  JenisPembayaranBku,
  LraRekeningItem,
  MasterKegiatanDpa,
  WorkflowSnapshot,
} from '../types/workflow.ts';

const STORAGE_KEY = 'smart_benda_workflow_v1';

function uid(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

const nowIso = () => new Date().toISOString();

/**
 * Contoh data awal (hanya digunakan pada mode Demo Cepat jika LocalStorage belum pernah diisi,
 * dan dapat dihapus/direset kapan saja oleh pengguna).
 */
function createInitialDemoSnapshot(): WorkflowSnapshot {
  const ts = '2026-07-24T08:00:00.000Z';
  const master1Id = 'mst-02-2-01-0022';
  const lra1Id = 'lra-5-1-02-01-01-0037';
  const lra2Id = 'lra-5-1-02-01-01-0024';

  const masterKegiatan: MasterKegiatanDpa[] = [
    {
      id: master1Id,
      fiscal_year: 2026,
      kode_rekening_dpa: '02.2.01.0022',
      nama_kegiatan:
        'Pengadaan Obat, Bahan Habis Pakai, Bahan Medis Habis Pakai, Vaksin, Makanan dan Minuman di Fasilitas Kesehatan',
      pptk_nama: 'Ida Rosidah, SKM, M.H.Kes',
      pptk_nip: '198508172 201001 2 008',
      sumber_anggaran: 'DBHCHT',
      bidang: 'Bidang Sumber Daya Kesehatan',
      created_by: null,
      created_at: ts,
      updated_at: ts,
    },
  ];

  const lraItems: LraRekeningItem[] = [
    {
      id: lra1Id,
      fiscal_year: 2026,
      master_kegiatan_id: master1Id,
      kode_rekening_kegiatan: '02.2.01.0022',
      kode_rekening_sub_kegiatan: '5.1.02.01.01.0037',
      uraian_kegiatan: 'Belanja Obat-Obatan-Obat',
      pagu_anggaran: 250_000_000,
      created_by: null,
      created_at: ts,
      updated_at: ts,
    },
    {
      id: lra2Id,
      fiscal_year: 2026,
      master_kegiatan_id: master1Id,
      kode_rekening_kegiatan: '02.2.01.0022',
      kode_rekening_sub_kegiatan: '5.1.02.01.01.0024',
      uraian_kegiatan: 'Belanja Alat/Bahan untuk Kegiatan Kantor - Alat Tulis Kantor',
      pagu_anggaran: 35_000_000,
      created_by: null,
      created_at: ts,
      updated_at: ts,
    },
  ];

  const bkuItems: BkuTransaksiItem[] = [
    {
      id: 'bku-demo-001',
      no_urut: 1,
      fiscal_year: 2026,
      tanggal_ls: '2026-07-24',
      no_ls_sipd: '32.72/03.0/000108/LS/1.02.0.00.0.00.01.0000/P2/5/2026',
      bulan_kegiatan: 'Juli',
      jenis_pembayaran: 'LS',
      no_sp2d: '32.72/04.0/000108/LS/1.02.0.00.0.00.01.0000/P2/7/2026',
      master_kegiatan_id: master1Id,
      kode_rekening_dpa: '02.2.01.0022',
      lra_item_id: lra1Id,
      kode_rekening_sub_kegiatan: '5.1.02.01.01.0037',
      uraian_sub_kegiatan: 'Belanja Obat-Obatan-Obat',
      pagu_anggaran: 250_000_000,
      anggaran_dicairkan: 45_245_265,
      saldo_kode_rekening: 204_754_735,
      catatan: '',
      created_by: null,
      created_at: ts,
      updated_at: ts,
    },
  ];

  return { masterKegiatan, lraItems, bkuItems };
}

function readLocalWorkflow(): WorkflowSnapshot {
  if (typeof window === 'undefined') {
    return createInitialDemoSnapshot();
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seed = createInitialDemoSnapshot();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
      return seed;
    }
    const parsed = JSON.parse(raw) as Partial<WorkflowSnapshot>;
    return {
      masterKegiatan: Array.isArray(parsed.masterKegiatan) ? parsed.masterKegiatan : [],
      lraItems: Array.isArray(parsed.lraItems) ? parsed.lraItems : [],
      bkuItems: Array.isArray(parsed.bkuItems) ? parsed.bkuItems : [],
    };
  } catch {
    return createInitialDemoSnapshot();
  }
}

function writeLocalWorkflow(snapshot: WorkflowSnapshot): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Abaikan error kuota localStorage
  }
}

export function clearLocalWorkflowData(): WorkflowSnapshot {
  const empty: WorkflowSnapshot = {
    masterKegiatan: [],
    lraItems: [],
    bkuItems: [],
  };
  writeLocalWorkflow(empty);
  return empty;
}

export function resetDemoWorkflowData(): WorkflowSnapshot {
  const demo = createInitialDemoSnapshot();
  writeLocalWorkflow(demo);
  return demo;
}

function isMissingTableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const msg = String((err as { message?: string }).message ?? '').toLowerCase();
  const code = String((err as { code?: string }).code ?? '');
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table')
  );
}

/**
 * Memuat seluruh data Master, LRA, dan BKU.
 * Jika Supabase aktif & tabel migrasi 010 tersedia, membaca dari PostgreSQL.
 * Jika Mode Cepat (previewMode) atau tabel 010 belum dimigrasi, membaca dari LocalStorage.
 */
export async function fetchWorkflowSnapshot(previewMode: boolean): Promise<{
  snapshot: WorkflowSnapshot;
  usingLocalFallback: boolean;
}> {
  if (previewMode || !supabase) {
    return { snapshot: readLocalWorkflow(), usingLocalFallback: true };
  }

  try {
    const [masterRes, lraRes, bkuRes] = await Promise.all([
      supabase
        .from('master_kegiatan_dpa')
        .select('*')
        .order('kode_rekening_dpa', { ascending: true }),
      supabase
        .from('lra_rekening')
        .select('*')
        .order('kode_rekening_kegiatan', { ascending: true })
        .order('kode_rekening_sub_kegiatan', { ascending: true }),
      supabase
        .from('bku_transaksi')
        .select('*')
        .order('no_urut', { ascending: true })
        .order('tanggal_ls', { ascending: true }),
    ]);

    if (masterRes.error) throw masterRes.error;
    if (lraRes.error) throw lraRes.error;
    if (bkuRes.error) throw bkuRes.error;

    const snapshot: WorkflowSnapshot = {
      masterKegiatan: (masterRes.data ?? []).map((row) => ({
        ...row,
        fiscal_year: Number(row.fiscal_year ?? 2026),
      })) as MasterKegiatanDpa[],
      lraItems: (lraRes.data ?? []).map((row) => ({
        ...row,
        fiscal_year: Number(row.fiscal_year ?? 2026),
        pagu_anggaran: Number(row.pagu_anggaran ?? 0),
      })) as LraRekeningItem[],
      bkuItems: (bkuRes.data ?? []).map((row) => ({
        ...row,
        no_urut: Number(row.no_urut ?? 1),
        fiscal_year: Number(row.fiscal_year ?? 2026),
        pagu_anggaran: Number(row.pagu_anggaran ?? 0),
        anggaran_dicairkan: Number(row.anggaran_dicairkan ?? 0),
        saldo_kode_rekening: Number(row.saldo_kode_rekening ?? 0),
      })) as BkuTransaksiItem[],
    };

    return { snapshot, usingLocalFallback: false };
  } catch (err) {
    if (isMissingTableError(err)) {
      return { snapshot: readLocalWorkflow(), usingLocalFallback: true };
    }
    throw err;
  }
}

// ============================================================================
// CRUD LANGKAH 1: DATABASE MASTER KEGIATAN DPA
// ============================================================================

export interface SaveMasterKegiatanInput {
  id?: string;
  fiscal_year: number;
  kode_rekening_dpa: string;
  nama_kegiatan: string;
  pptk_nama: string;
  pptk_nip: string;
  sumber_anggaran: string;
  bidang: string;
  actor_id: string | null;
}

export async function saveMasterKegiatan(
  input: SaveMasterKegiatanInput,
  useLocal: boolean,
): Promise<MasterKegiatanDpa> {
  const cleanKode = input.kode_rekening_dpa.trim();
  const cleanNama = input.nama_kegiatan.trim();
  const cleanPptk = input.pptk_nama.trim();
  const cleanNip = input.pptk_nip.trim();
  const cleanSumber = input.sumber_anggaran.trim();

  if (!cleanKode) throw new Error('No Kode Rekening DPA Kegiatan wajib diisi.');
  if (!cleanNama) throw new Error('Nama Kegiatan wajib diisi.');
  if (!cleanPptk) throw new Error('Nama PPTK wajib diisi.');
  if (!cleanSumber) throw new Error('Sumber Anggaran wajib diisi.');

  if (useLocal || !supabase) {
    const state = readLocalWorkflow();
    const ts = nowIso();

    if (input.id) {
      const idx = state.masterKegiatan.findIndex((m) => m.id === input.id);
      if (idx === -1) throw new Error('Data Master Kegiatan tidak ditemukan.');
      const updated: MasterKegiatanDpa = {
        ...state.masterKegiatan[idx],
        fiscal_year: input.fiscal_year,
        kode_rekening_dpa: cleanKode,
        nama_kegiatan: cleanNama,
        pptk_nama: cleanPptk,
        pptk_nip: cleanNip,
        sumber_anggaran: cleanSumber,
        bidang: input.bidang.trim() || state.masterKegiatan[idx].bidang,
        updated_at: ts,
      };
      state.masterKegiatan[idx] = updated;
      // Sinkronkan kode rekening kegiatan pada LRA & BKU terkait
      state.lraItems = state.lraItems.map((l) =>
        l.master_kegiatan_id === updated.id
          ? { ...l, kode_rekening_kegiatan: updated.kode_rekening_dpa, updated_at: ts }
          : l,
      );
      state.bkuItems = state.bkuItems.map((b) =>
        b.master_kegiatan_id === updated.id
          ? { ...b, kode_rekening_dpa: updated.kode_rekening_dpa, updated_at: ts }
          : b,
      );
      writeLocalWorkflow(state);
      return updated;
    }

    const dup = state.masterKegiatan.some(
      (m) =>
        m.fiscal_year === input.fiscal_year &&
        m.kode_rekening_dpa.toLowerCase() === cleanKode.toLowerCase() &&
        m.sumber_anggaran.toLowerCase() === cleanSumber.toLowerCase(),
    );
    if (dup) {
      throw new Error(
        `Kode Rekening DPA "${cleanKode}" dengan sumber anggaran "${cleanSumber}" sudah terdaftar.`,
      );
    }

    const created: MasterKegiatanDpa = {
      id: uid('mst'),
      fiscal_year: input.fiscal_year,
      kode_rekening_dpa: cleanKode,
      nama_kegiatan: cleanNama,
      pptk_nama: cleanPptk,
      pptk_nip: cleanNip,
      sumber_anggaran: cleanSumber,
      bidang: input.bidang.trim() || 'Bidang Dinas Kesehatan',
      created_by: input.actor_id,
      created_at: ts,
      updated_at: ts,
    };
    state.masterKegiatan.push(created);
    writeLocalWorkflow(state);
    return created;
  }

  if (input.id) {
    const { data, error } = await supabase
      .from('master_kegiatan_dpa')
      .update({
        fiscal_year: input.fiscal_year,
        kode_rekening_dpa: cleanKode,
        nama_kegiatan: cleanNama,
        pptk_nama: cleanPptk,
        pptk_nip: cleanNip,
        sumber_anggaran: cleanSumber,
        bidang: input.bidang.trim(),
      })
      .eq('id', input.id)
      .select('*')
      .single();
    if (error) throw new Error(error.message);

    await supabase
      .from('lra_rekening')
      .update({ kode_rekening_kegiatan: cleanKode })
      .eq('master_kegiatan_id', input.id);
    await supabase
      .from('bku_transaksi')
      .update({ kode_rekening_dpa: cleanKode })
      .eq('master_kegiatan_id', input.id);

    return data as MasterKegiatanDpa;
  }

  const { data, error } = await supabase
    .from('master_kegiatan_dpa')
    .insert({
      fiscal_year: input.fiscal_year,
      kode_rekening_dpa: cleanKode,
      nama_kegiatan: cleanNama,
      pptk_nama: cleanPptk,
      pptk_nip: cleanNip,
      sumber_anggaran: cleanSumber,
      bidang: input.bidang.trim() || 'Bidang Dinas Kesehatan',
      created_by: input.actor_id,
    })
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return data as MasterKegiatanDpa;
}

export async function deleteMasterKegiatan(id: string, useLocal: boolean): Promise<void> {
  if (useLocal || !supabase) {
    const state = readLocalWorkflow();
    const hasBku = state.bkuItems.some((b) => b.master_kegiatan_id === id);
    if (hasBku) {
      throw new Error(
        'Master Kegiatan ini sudah memiliki transaksi BKU. Hapus transaksi BKU terkait terlebih dahulu.',
      );
    }
    state.lraItems = state.lraItems.filter((l) => l.master_kegiatan_id !== id);
    state.masterKegiatan = state.masterKegiatan.filter((m) => m.id !== id);
    writeLocalWorkflow(state);
    return;
  }

  const { error } = await supabase.from('master_kegiatan_dpa').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

// ============================================================================
// CRUD LANGKAH 2: LAPORAN REALISASI ANGGARAN (LRA)
// ============================================================================

export interface SaveLraRekeningInput {
  id?: string;
  fiscal_year: number;
  master_kegiatan_id: string;
  kode_rekening_kegiatan: string;
  kode_rekening_sub_kegiatan: string;
  uraian_kegiatan: string;
  pagu_anggaran: number;
  actor_id: string | null;
}

export async function saveLraRekening(
  input: SaveLraRekeningInput,
  useLocal: boolean,
): Promise<LraRekeningItem> {
  const cleanKodeKeg = input.kode_rekening_kegiatan.trim();
  const cleanKodeSub = input.kode_rekening_sub_kegiatan.trim();
  const cleanUraian = input.uraian_kegiatan.trim();
  const pagu = Number(input.pagu_anggaran);

  if (!input.master_kegiatan_id || !cleanKodeKeg) {
    throw new Error('Pilih Kode Rekening Kegiatan (Master DPA) terlebih dahulu.');
  }
  if (!cleanKodeSub) {
    throw new Error('Kode Rekening Sub Kegiatan wajib diisi.');
  }
  if (!cleanUraian) {
    throw new Error('Nama Uraian Kegiatan wajib diisi.');
  }
  if (!Number.isFinite(pagu) || pagu < 0) {
    throw new Error('Pagu Anggaran harus berupa angka valid (>= 0).');
  }

  if (useLocal || !supabase) {
    const state = readLocalWorkflow();
    const ts = nowIso();

    if (input.id) {
      const idx = state.lraItems.findIndex((l) => l.id === input.id);
      if (idx === -1) throw new Error('Baris LRA tidak ditemukan.');
      const updated: LraRekeningItem = {
        ...state.lraItems[idx],
        fiscal_year: input.fiscal_year,
        master_kegiatan_id: input.master_kegiatan_id,
        kode_rekening_kegiatan: cleanKodeKeg,
        kode_rekening_sub_kegiatan: cleanKodeSub,
        uraian_kegiatan: cleanUraian,
        pagu_anggaran: pagu,
        updated_at: ts,
      };
      state.lraItems[idx] = updated;
      state.bkuItems = state.bkuItems.map((b) =>
        b.lra_item_id === updated.id
          ? {
              ...b,
              kode_rekening_sub_kegiatan: updated.kode_rekening_sub_kegiatan,
              uraian_sub_kegiatan: updated.uraian_kegiatan,
              updated_at: ts,
            }
          : b,
      );
      writeLocalWorkflow(state);
      return updated;
    }

    const dup = state.lraItems.some(
      (l) =>
        l.master_kegiatan_id === input.master_kegiatan_id &&
        l.kode_rekening_sub_kegiatan.toLowerCase() === cleanKodeSub.toLowerCase(),
    );
    if (dup) {
      throw new Error(
        `Kode Rekening Sub Kegiatan "${cleanKodeSub}" sudah ada pada kegiatan "${cleanKodeKeg}".`,
      );
    }

    const created: LraRekeningItem = {
      id: uid('lra'),
      fiscal_year: input.fiscal_year,
      master_kegiatan_id: input.master_kegiatan_id,
      kode_rekening_kegiatan: cleanKodeKeg,
      kode_rekening_sub_kegiatan: cleanKodeSub,
      uraian_kegiatan: cleanUraian,
      pagu_anggaran: pagu,
      created_by: input.actor_id,
      created_at: ts,
      updated_at: ts,
    };
    state.lraItems.push(created);
    writeLocalWorkflow(state);
    return created;
  }

  if (input.id) {
    const { data, error } = await supabase
      .from('lra_rekening')
      .update({
        fiscal_year: input.fiscal_year,
        master_kegiatan_id: input.master_kegiatan_id,
        kode_rekening_kegiatan: cleanKodeKeg,
        kode_rekening_sub_kegiatan: cleanKodeSub,
        uraian_kegiatan: cleanUraian,
        pagu_anggaran: pagu,
      })
      .eq('id', input.id)
      .select('*')
      .single();
    if (error) throw new Error(error.message);

    await supabase
      .from('bku_transaksi')
      .update({
        kode_rekening_sub_kegiatan: cleanKodeSub,
        uraian_sub_kegiatan: cleanUraian,
      })
      .eq('lra_item_id', input.id);

    return { ...data, pagu_anggaran: Number(data.pagu_anggaran ?? 0) } as LraRekeningItem;
  }

  const { data, error } = await supabase
    .from('lra_rekening')
    .insert({
      fiscal_year: input.fiscal_year,
      master_kegiatan_id: input.master_kegiatan_id,
      kode_rekening_kegiatan: cleanKodeKeg,
      kode_rekening_sub_kegiatan: cleanKodeSub,
      uraian_kegiatan: cleanUraian,
      pagu_anggaran: pagu,
      created_by: input.actor_id,
    })
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return { ...data, pagu_anggaran: Number(data.pagu_anggaran ?? 0) } as LraRekeningItem;
}

export async function deleteLraRekening(id: string, useLocal: boolean): Promise<void> {
  if (useLocal || !supabase) {
    const state = readLocalWorkflow();
    const hasBku = state.bkuItems.some((b) => b.lra_item_id === id);
    if (hasBku) {
      throw new Error(
        'Kode Rekening Sub Kegiatan ini sudah digunakan di BKU. Hapus transaksi BKU terkait terlebih dahulu.',
      );
    }
    state.lraItems = state.lraItems.filter((l) => l.id !== id);
    writeLocalWorkflow(state);
    return;
  }

  const { error } = await supabase.from('lra_rekening').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

// ============================================================================
// CRUD LANGKAH 3: BUKU KAS UMUM (BKU)
// ============================================================================

export interface SaveBkuTransaksiInput {
  id?: string;
  fiscal_year: number;
  tanggal_ls: string;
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
  catatan?: string;
  actor_id: string | null;
}

export async function saveBkuTransaksi(
  input: SaveBkuTransaksiInput,
  useLocal: boolean,
): Promise<BkuTransaksiItem> {
  if (!input.tanggal_ls) throw new Error('Tanggal pembuatan LS wajib diisi.');
  if (!input.no_ls_sipd.trim()) throw new Error('No LS (dari SIPD) wajib diisi.');
  if (!input.bulan_kegiatan) throw new Error('Bulan kegiatan wajib dipilih.');
  if (!input.master_kegiatan_id) throw new Error('Kode Rekening DPA Kegiatan wajib dipilih.');
  if (!input.lra_item_id) throw new Error('No Kode Rekening Sub Kegiatan wajib dipilih.');

  const pagu = Number(input.pagu_anggaran);
  const cair = Number(input.anggaran_dicairkan);
  const saldo = Number(input.saldo_kode_rekening);

  if (!Number.isFinite(cair) || cair <= 0) {
    throw new Error('Anggaran yang dicairkan harus lebih besar dari Rp 0.');
  }

  if (useLocal || !supabase) {
    const state = readLocalWorkflow();
    const ts = nowIso();

    if (input.id) {
      const idx = state.bkuItems.findIndex((b) => b.id === input.id);
      if (idx === -1) throw new Error('Transaksi BKU tidak ditemukan.');
      const updated: BkuTransaksiItem = {
        ...state.bkuItems[idx],
        fiscal_year: input.fiscal_year,
        tanggal_ls: input.tanggal_ls,
        no_ls_sipd: input.no_ls_sipd.trim(),
        bulan_kegiatan: input.bulan_kegiatan,
        jenis_pembayaran: input.jenis_pembayaran,
        no_sp2d: input.no_sp2d.trim(),
        master_kegiatan_id: input.master_kegiatan_id,
        kode_rekening_dpa: input.kode_rekening_dpa.trim(),
        lra_item_id: input.lra_item_id,
        kode_rekening_sub_kegiatan: input.kode_rekening_sub_kegiatan.trim(),
        uraian_sub_kegiatan: input.uraian_sub_kegiatan.trim(),
        pagu_anggaran: pagu,
        anggaran_dicairkan: cair,
        saldo_kode_rekening: saldo,
        catatan: (input.catatan ?? '').trim(),
        updated_at: ts,
      };
      state.bkuItems[idx] = updated;
      writeLocalWorkflow(state);
      return updated;
    }

    const nextNoUrut =
      state.bkuItems.reduce((max, item) => Math.max(max, item.no_urut || 0), 0) + 1;

    const created: BkuTransaksiItem = {
      id: uid('bku'),
      no_urut: nextNoUrut,
      fiscal_year: input.fiscal_year,
      tanggal_ls: input.tanggal_ls,
      no_ls_sipd: input.no_ls_sipd.trim(),
      bulan_kegiatan: input.bulan_kegiatan,
      jenis_pembayaran: input.jenis_pembayaran,
      no_sp2d: input.no_sp2d.trim(),
      master_kegiatan_id: input.master_kegiatan_id,
      kode_rekening_dpa: input.kode_rekening_dpa.trim(),
      lra_item_id: input.lra_item_id,
      kode_rekening_sub_kegiatan: input.kode_rekening_sub_kegiatan.trim(),
      uraian_sub_kegiatan: input.uraian_sub_kegiatan.trim(),
      pagu_anggaran: pagu,
      anggaran_dicairkan: cair,
      saldo_kode_rekening: saldo,
      catatan: (input.catatan ?? '').trim(),
      created_by: input.actor_id,
      created_at: ts,
      updated_at: ts,
    };
    state.bkuItems.push(created);
    writeLocalWorkflow(state);
    return created;
  }

  if (input.id) {
    const { data, error } = await supabase
      .from('bku_transaksi')
      .update({
        fiscal_year: input.fiscal_year,
        tanggal_ls: input.tanggal_ls,
        no_ls_sipd: input.no_ls_sipd.trim(),
        bulan_kegiatan: input.bulan_kegiatan,
        jenis_pembayaran: input.jenis_pembayaran,
        no_sp2d: input.no_sp2d.trim(),
        master_kegiatan_id: input.master_kegiatan_id,
        kode_rekening_dpa: input.kode_rekening_dpa.trim(),
        lra_item_id: input.lra_item_id,
        kode_rekening_sub_kegiatan: input.kode_rekening_sub_kegiatan.trim(),
        uraian_sub_kegiatan: input.uraian_sub_kegiatan.trim(),
        pagu_anggaran: pagu,
        anggaran_dicairkan: cair,
        saldo_kode_rekening: saldo,
        catatan: (input.catatan ?? '').trim(),
      })
      .eq('id', input.id)
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return {
      ...data,
      no_urut: Number(data.no_urut ?? 1),
      pagu_anggaran: Number(data.pagu_anggaran ?? 0),
      anggaran_dicairkan: Number(data.anggaran_dicairkan ?? 0),
      saldo_kode_rekening: Number(data.saldo_kode_rekening ?? 0),
    } as BkuTransaksiItem;
  }

  const { data: maxRows } = await supabase
    .from('bku_transaksi')
    .select('no_urut')
    .eq('fiscal_year', input.fiscal_year)
    .order('no_urut', { ascending: false })
    .limit(1);

  const nextNoUrut = Number(maxRows?.[0]?.no_urut ?? 0) + 1;

  const { data, error } = await supabase
    .from('bku_transaksi')
    .insert({
      no_urut: nextNoUrut,
      fiscal_year: input.fiscal_year,
      tanggal_ls: input.tanggal_ls,
      no_ls_sipd: input.no_ls_sipd.trim(),
      bulan_kegiatan: input.bulan_kegiatan,
      jenis_pembayaran: input.jenis_pembayaran,
      no_sp2d: input.no_sp2d.trim(),
      master_kegiatan_id: input.master_kegiatan_id,
      kode_rekening_dpa: input.kode_rekening_dpa.trim(),
      lra_item_id: input.lra_item_id,
      kode_rekening_sub_kegiatan: input.kode_rekening_sub_kegiatan.trim(),
      uraian_sub_kegiatan: input.uraian_sub_kegiatan.trim(),
      pagu_anggaran: pagu,
      anggaran_dicairkan: cair,
      saldo_kode_rekening: saldo,
      catatan: (input.catatan ?? '').trim(),
      created_by: input.actor_id,
    })
    .select('*')
    .single();

  if (error) throw new Error(error.message);
  return {
    ...data,
    no_urut: Number(data.no_urut ?? 1),
    pagu_anggaran: Number(data.pagu_anggaran ?? 0),
    anggaran_dicairkan: Number(data.anggaran_dicairkan ?? 0),
    saldo_kode_rekening: Number(data.saldo_kode_rekening ?? 0),
  } as BkuTransaksiItem;
}

export async function deleteBkuTransaksi(id: string, useLocal: boolean): Promise<void> {
  if (useLocal || !supabase) {
    const state = readLocalWorkflow();
    state.bkuItems = state.bkuItems
      .filter((b) => b.id !== id)
      .map((item, idx) => ({ ...item, no_urut: idx + 1 }));
    writeLocalWorkflow(state);
    return;
  }

  const { error } = await supabase.from('bku_transaksi').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

// ============================================================================
// EKSPOR WORKBOOK EXCEL TERPADU (SHEET: master, LRA, bku)
// ============================================================================

export async function exportWorkflowToExcel(
  snapshot: WorkflowSnapshot,
  fiscalYear: number,
): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SMART BENDA';
  wb.created = new Date();

  const masterById = new Map(snapshot.masterKegiatan.map((m) => [m.id, m]));

  // Sheet 1: master
  const wsMaster = wb.addWorksheet('master');
  wsMaster.columns = [
    { header: 'No', key: 'no', width: 6 },
    { header: 'No Kode Rekening DPA Kegiatan', key: 'kode', width: 26 },
    { header: 'Nama Kegiatan', key: 'nama', width: 52 },
    { header: 'PPTK', key: 'pptk', width: 30 },
    { header: 'NIP PPTK', key: 'nip', width: 26 },
    { header: 'Sumber Anggaran', key: 'sumber', width: 20 },
  ];
  wsMaster.getRow(1).font = { bold: true };
  snapshot.masterKegiatan.forEach((m, idx) => {
    wsMaster.addRow({
      no: idx + 1,
      kode: m.kode_rekening_dpa,
      nama: m.nama_kegiatan,
      pptk: m.pptk_nama,
      nip: m.pptk_nip,
      sumber: m.sumber_anggaran,
    });
  });

  // Sheet 2: LRA
  const wsLra = wb.addWorksheet('LRA');
  wsLra.columns = [
    { header: 'No', key: 'no', width: 6 },
    { header: 'Kode Rekening Kegiatan', key: 'kodeKeg', width: 24 },
    { header: 'Nama Kegiatan DPA', key: 'namaKeg', width: 44 },
    { header: 'Sumber Anggaran', key: 'sumber', width: 18 },
    { header: 'Kode Rekening Sub Kegiatan', key: 'kodeSub', width: 26 },
    { header: 'Nama Uraian Kegiatan', key: 'uraian', width: 42 },
    { header: 'Pagu Anggaran (Rp)', key: 'pagu', width: 22 },
    { header: 'Realisasi BKU (Rp)', key: 'realisasi', width: 22 },
    { header: 'Sisa Anggaran (Rp)', key: 'sisa', width: 22 },
  ];
  wsLra.getRow(1).font = { bold: true };
  snapshot.lraItems.forEach((l, idx) => {
    const master = masterById.get(l.master_kegiatan_id);
    const realisasi = snapshot.bkuItems
      .filter((b) => b.lra_item_id === l.id)
      .reduce((acc, b) => acc + b.anggaran_dicairkan, 0);
    const row = wsLra.addRow({
      no: idx + 1,
      kodeKeg: l.kode_rekening_kegiatan,
      namaKeg: master?.nama_kegiatan ?? '-',
      sumber: master?.sumber_anggaran ?? '-',
      kodeSub: l.kode_rekening_sub_kegiatan,
      uraian: l.uraian_kegiatan,
      pagu: l.pagu_anggaran,
      realisasi,
      sisa: l.pagu_anggaran - realisasi,
    });
    row.getCell('pagu').numFmt = '#,##0';
    row.getCell('realisasi').numFmt = '#,##0';
    row.getCell('sisa').numFmt = '#,##0';
  });

  // Sheet 3: bku
  const wsBku = wb.addWorksheet('bku');
  wsBku.columns = [
    { header: 'No', key: 'no', width: 6 },
    { header: 'Tanggal LS', key: 'tanggal', width: 15 },
    { header: 'No LS (SIPD)', key: 'noLs', width: 46 },
    { header: 'Bulan Kegiatan', key: 'bulan', width: 16 },
    { header: 'Jenis Pembayaran', key: 'jenis', width: 18 },
    { header: 'No SP2D', key: 'sp2d', width: 42 },
    { header: 'Kode Rekening DPA Kegiatan', key: 'kodeKeg', width: 26 },
    { header: 'Kode Rekening Sub Kegiatan', key: 'kodeSub', width: 26 },
    { header: 'Uraian Kode Rekening Sub Kegiatan', key: 'uraian', width: 42 },
    { header: 'Pagu Anggaran (Rp)', key: 'pagu', width: 20 },
    { header: 'Anggaran Dicairkan (Rp)', key: 'cair', width: 22 },
    { header: 'Saldo Kode Rekening (Rp)', key: 'saldo', width: 22 },
  ];
  wsBku.getRow(1).font = { bold: true };
  snapshot.bkuItems.forEach((b, idx) => {
    const row = wsBku.addRow({
      no: b.no_urut || idx + 1,
      tanggal: b.tanggal_ls,
      noLs: b.no_ls_sipd,
      bulan: b.bulan_kegiatan,
      jenis: b.jenis_pembayaran,
      sp2d: b.no_sp2d,
      kodeKeg: b.kode_rekening_dpa,
      kodeSub: b.kode_rekening_sub_kegiatan,
      uraian: b.uraian_sub_kegiatan,
      pagu: b.pagu_anggaran,
      cair: b.anggaran_dicairkan,
      saldo: b.saldo_kode_rekening,
    });
    row.getCell('pagu').numFmt = '#,##0';
    row.getCell('cair').numFmt = '#,##0';
    row.getCell('saldo').numFmt = '#,##0';
  });

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `SMART_BENDA_BKU_TA_${fiscalYear}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
