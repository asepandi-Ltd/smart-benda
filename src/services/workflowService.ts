import ExcelJS from 'exceljs';
import { supabase } from '../lib/supabase.ts';
import {
  BULAN_INDONESIA,
  type BkuTransaksiItem,
  type BulanKegiatan,
  type JenisPembayaranBku,
  type LraRekeningItem,
  type MasterKegiatanDpa,
  type WorkflowSnapshot,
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
      tahap_dpa: 'DPA Murni',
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
      sumber_anggaran: 'DBHCHT',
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
      sumber_anggaran: 'DBHCHT',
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
    const masters: MasterKegiatanDpa[] = Array.isArray(parsed.masterKegiatan)
      ? parsed.masterKegiatan.map((m) => ({
          ...m,
          tahap_dpa: m.tahap_dpa?.trim() || 'DPA Murni',
        }))
      : [];
    const masterById = new Map(masters.map((m) => [m.id, m]));
    return {
      masterKegiatan: masters,
      lraItems: Array.isArray(parsed.lraItems)
        ? parsed.lraItems.map((l) => ({
            ...l,
            sumber_anggaran:
              l.sumber_anggaran?.trim() ||
              masterById.get(l.master_kegiatan_id)?.sumber_anggaran?.trim() ||
              '',
          }))
        : [],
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
        tahap_dpa: String(row.tahap_dpa ?? 'DPA Murni').trim() || 'DPA Murni',
      })) as MasterKegiatanDpa[],
      lraItems: (lraRes.data ?? []).map((row) => ({
        ...row,
        fiscal_year: Number(row.fiscal_year ?? 2026),
        sumber_anggaran: String(row.sumber_anggaran ?? '').trim(),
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
  tahap_dpa?: string;
  kode_rekening_dpa: string;
  nama_kegiatan: string;
  pptk_nama: string;
  pptk_nip: string;
  sumber_anggaran?: string;
  bidang: string;
  actor_id: string | null;
}

export async function saveMasterKegiatan(
  input: SaveMasterKegiatanInput,
  useLocal: boolean,
): Promise<MasterKegiatanDpa> {
  const cleanTahap = (input.tahap_dpa ?? 'DPA Murni').trim() || 'DPA Murni';
  const cleanKode = input.kode_rekening_dpa.trim();
  const cleanNama = input.nama_kegiatan.trim();
  const cleanPptk = input.pptk_nama.trim();
  const cleanNip = input.pptk_nip.trim();
  const cleanSumber = (input.sumber_anggaran ?? '').trim();

  if (!cleanKode) throw new Error('No Kode Rekening DPA Kegiatan wajib diisi.');
  if (!cleanNama) throw new Error('Nama Kegiatan wajib diisi.');
  if (!cleanPptk) throw new Error('Nama PPTK wajib diisi.');

  if (useLocal || !supabase) {
    const state = readLocalWorkflow();
    const ts = nowIso();

    if (input.id) {
      const idx = state.masterKegiatan.findIndex((m) => m.id === input.id);
      if (idx === -1) throw new Error('Data Master Kegiatan tidak ditemukan.');
      const updated: MasterKegiatanDpa = {
        ...state.masterKegiatan[idx],
        fiscal_year: input.fiscal_year,
        tahap_dpa: cleanTahap,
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
        (m.tahap_dpa || 'DPA Murni').toLowerCase() === cleanTahap.toLowerCase() &&
        m.kode_rekening_dpa.toLowerCase() === cleanKode.toLowerCase(),
    );
    if (dup) {
      throw new Error(
        `Kode Rekening "${cleanKode}" (${cleanTahap}) sudah terdaftar. Gunakan Tahap DPA berbeda (mis. DPA Perubahan) jika tidak ingin menimpa.`,
      );
    }

    const created: MasterKegiatanDpa = {
      id: uid('mst'),
      fiscal_year: input.fiscal_year,
      tahap_dpa: cleanTahap,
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
        tahap_dpa: cleanTahap,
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
      tahap_dpa: cleanTahap,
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
  sumber_anggaran: string;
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
  const cleanSumber = input.sumber_anggaran.trim();
  const cleanKodeSub = input.kode_rekening_sub_kegiatan.trim();
  const cleanUraian = input.uraian_kegiatan.trim();
  const pagu = Number(input.pagu_anggaran);

  if (!input.master_kegiatan_id || !cleanKodeKeg) {
    throw new Error('Pilih Kode Rekening Kegiatan (Master DPA) terlebih dahulu.');
  }
  if (!cleanSumber) {
    throw new Error('Sumber Anggaran wajib diisi.');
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
        sumber_anggaran: cleanSumber,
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
        l.kode_rekening_sub_kegiatan.toLowerCase() === cleanKodeSub.toLowerCase() &&
        (l.sumber_anggaran || '').toLowerCase() === cleanSumber.toLowerCase(),
    );
    if (dup) {
      throw new Error(
        `Kode Rekening Sub Kegiatan "${cleanKodeSub}" (${cleanSumber}) sudah ada pada kegiatan "${cleanKodeKeg}".`,
      );
    }

    const created: LraRekeningItem = {
      id: uid('lra'),
      fiscal_year: input.fiscal_year,
      master_kegiatan_id: input.master_kegiatan_id,
      kode_rekening_kegiatan: cleanKodeKeg,
      sumber_anggaran: cleanSumber,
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
        sumber_anggaran: cleanSumber,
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

    return {
      ...data,
      sumber_anggaran: String(data.sumber_anggaran ?? cleanSumber).trim(),
      pagu_anggaran: Number(data.pagu_anggaran ?? 0),
    } as LraRekeningItem;
  }

  const { data, error } = await supabase
    .from('lra_rekening')
    .insert({
      fiscal_year: input.fiscal_year,
      master_kegiatan_id: input.master_kegiatan_id,
      kode_rekening_kegiatan: cleanKodeKeg,
      sumber_anggaran: cleanSumber,
      kode_rekening_sub_kegiatan: cleanKodeSub,
      uraian_kegiatan: cleanUraian,
      pagu_anggaran: pagu,
      created_by: input.actor_id,
    })
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return {
    ...data,
    sumber_anggaran: String(data.sumber_anggaran ?? cleanSumber).trim(),
    pagu_anggaran: Number(data.pagu_anggaran ?? 0),
  } as LraRekeningItem;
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
    { header: 'Tahap DPA', key: 'tahap', width: 18 },
    { header: 'No Kode Rekening DPA Kegiatan', key: 'kode', width: 26 },
    { header: 'Nama Kegiatan', key: 'nama', width: 52 },
    { header: 'PPTK', key: 'pptk', width: 30 },
    { header: 'NIP PPTK', key: 'nip', width: 26 },
  ];
  wsMaster.getRow(1).font = { bold: true };
  snapshot.masterKegiatan.forEach((m, idx) => {
    wsMaster.addRow({
      no: idx + 1,
      tahap: m.tahap_dpa || 'DPA Murni',
      kode: m.kode_rekening_dpa,
      nama: m.nama_kegiatan,
      pptk: m.pptk_nama,
      nip: m.pptk_nip,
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
      sumber: l.sumber_anggaran || master?.sumber_anggaran || '-',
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

// ============================================================================
// IMPOR EXCEL & UNDUH TEMPLATE UNTUK MASTER, LRA, DAN BKU
// ============================================================================

export interface ExcelImportResult {
  inserted: number;
  updated: number;
  skipped: number;
  errors: string[];
}

function normalizeHeader(value: unknown): string {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function cellToText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === 'object') {
    const obj = value as { text?: string; result?: unknown; richText?: { text: string }[] };
    if (Array.isArray(obj.richText)) {
      return obj.richText.map((r) => r.text).join('').trim();
    }
    if (typeof obj.text === 'string') return obj.text.trim();
    if (obj.result !== undefined) return cellToText(obj.result);
  }
  return String(value).trim();
}

function cellToNumber(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const text = cellToText(value);
  if (!text) return 0;
  // Tangani format angka Indonesia (1.000.000 atau 1.000.000,50) maupun internasional
  const stripped = text.replace(/rp/gi, '').replace(/\s+/g, '');
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(stripped)) {
    return Number(stripped.replace(/\./g, '').replace(',', '.')) || 0;
  }
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(stripped)) {
    return Number(stripped.replace(/,/g, '')) || 0;
  }
  const clean = stripped.replace(/[^\d.-]/g, '');
  return Number(clean) || 0;
}

function cellToIsoDate(value: unknown): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  const text = cellToText(value);
  if (!text) return new Date().toISOString().slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) {
    return text.slice(0, 10);
  }
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(text);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  const parsed = new Date(text);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return new Date().toISOString().slice(0, 10);
}

function resolveBulanFromInput(rawBulan: string, isoDate: string): BulanKegiatan {
  const clean = rawBulan.trim().toLowerCase();
  if (clean) {
    const matched = BULAN_INDONESIA.find(
      (b) => b.toLowerCase() === clean || b.toLowerCase().startsWith(clean.slice(0, 3)),
    );
    if (matched) return matched;
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  const idx = m ? Math.max(0, Math.min(11, Number(m[2]) - 1)) : new Date().getMonth();
  return BULAN_INDONESIA[idx] ?? 'Januari';
}

function resolveJenisPembayaran(raw: string): JenisPembayaranBku {
  const clean = raw.trim().toUpperCase();
  if (clean === 'GU') return 'GU';
  if (clean === 'UP/GU' || clean === 'UP' || clean === 'UPGU') return 'UP/GU';
  return 'LS';
}

async function readWorksheetRows(
  file: File,
  preferredSheetNames: string[],
): Promise<{ headers: string[]; rows: unknown[][] }> {
  const buffer = await file.arrayBuffer();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);

  let ws = wb.worksheets.find((sheet) =>
    preferredSheetNames.some((n) => sheet.name.trim().toLowerCase() === n.toLowerCase()),
  );
  if (!ws) {
    ws = wb.worksheets[0];
  }
  if (!ws) {
    throw new Error('File Excel tidak memiliki sheet yang dapat dibaca.');
  }

  let headerRowIndex = -1;
  let headers: string[] = [];

  for (let r = 1; r <= Math.min(15, ws.rowCount); r++) {
    const row = ws.getRow(r);
    const vals: string[] = [];
    let nonEmptyCount = 0;
    for (let c = 1; c <= Math.max(row.cellCount, 12); c++) {
      const txt = cellToText(row.getCell(c).value);
      vals.push(txt);
      if (txt) nonEmptyCount++;
    }
    if (nonEmptyCount >= 2) {
      headerRowIndex = r;
      headers = vals;
      break;
    }
  }

  if (headerRowIndex === -1) {
    throw new Error('Baris header kolom tidak ditemukan di file Excel.');
  }

  const rows: unknown[][] = [];
  for (let r = headerRowIndex + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const vals: unknown[] = [];
    let hasValue = false;
    for (let c = 1; c <= headers.length; c++) {
      const v = row.getCell(c).value;
      if (cellToText(v) !== '') hasValue = true;
      vals.push(v);
    }
    if (hasValue) rows.push(vals);
  }

  return { headers, rows };
}

function findColumnIndex(headers: string[], aliases: string[]): number {
  const normHeaders = headers.map(normalizeHeader);
  for (const alias of aliases) {
    const target = normalizeHeader(alias);
    const exact = normHeaders.findIndex((h) => h === target);
    if (exact !== -1) return exact;
  }
  for (const alias of aliases) {
    const target = normalizeHeader(alias);
    const partial = normHeaders.findIndex((h) => h.includes(target));
    if (partial !== -1) return partial;
  }
  return -1;
}

export async function importMasterFromExcel(
  file: File,
  params: {
    fiscalYear: number;
    bidang: string;
    actorId: string | null;
    existingMaster: MasterKegiatanDpa[];
    useLocal: boolean;
  },
): Promise<ExcelImportResult> {
  const { headers, rows } = await readWorksheetRows(file, ['master', 'database master']);

  const idxTahap = findColumnIndex(headers, ['Tahap DPA', 'Jenis DPA', 'Tahap']);
  const idxKode = findColumnIndex(headers, [
    'No Kode Rekening DPA Kegiatan',
    'Kode Rekening DPA Kegiatan',
    'Kode Rekening DPA',
    'Kode DPA',
    'Kode Rekening Kegiatan',
  ]);
  const idxNama = findColumnIndex(headers, ['Nama Kegiatan', 'Kegiatan', 'Uraian Kegiatan']);
  const idxPptk = findColumnIndex(headers, ['PPTK', 'Nama PPTK']);
  const idxNip = findColumnIndex(headers, ['NIP PPTK', 'NIP']);
  const idxSumber = findColumnIndex(headers, ['Sumber Anggaran', 'Sumber Dana', 'Sumber']);

  if (idxKode === -1 || idxNama === -1) {
    throw new Error(
      'Kolom wajib "No Kode Rekening DPA Kegiatan" dan "Nama Kegiatan" tidak ditemukan pada Excel.',
    );
  }

  const result: ExcelImportResult = { inserted: 0, updated: 0, skipped: 0, errors: [] };

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const tahap = (idxTahap >= 0 ? cellToText(row[idxTahap]) : '') || 'DPA Murni';
    const kode = cellToText(row[idxKode]);
    const nama = cellToText(row[idxNama]);
    const pptk = idxPptk >= 0 ? cellToText(row[idxPptk]) : '';
    const nip = idxNip >= 0 ? cellToText(row[idxNip]) : '';
    const sumber = (idxSumber >= 0 ? cellToText(row[idxSumber]) : '') || 'APBD';

    if (!kode || !nama) {
      result.skipped++;
      continue;
    }

    const existing = params.existingMaster.find(
      (m) =>
        m.fiscal_year === params.fiscalYear &&
        (m.tahap_dpa || 'DPA Murni').toLowerCase() === tahap.toLowerCase() &&
        m.kode_rekening_dpa.toLowerCase() === kode.toLowerCase(),
    );

    try {
      await saveMasterKegiatan(
        {
          id: existing?.id,
          fiscal_year: params.fiscalYear,
          tahap_dpa: tahap,
          kode_rekening_dpa: kode,
          nama_kegiatan: nama,
          pptk_nama: pptk || existing?.pptk_nama || '-',
          pptk_nip: nip || existing?.pptk_nip || '',
          sumber_anggaran: sumber,
          bidang: params.bidang,
          actor_id: params.actorId,
        },
        params.useLocal,
      );
      if (existing) result.updated++;
      else result.inserted++;
    } catch (err) {
      result.skipped++;
      result.errors.push(
        `Baris ${i + 2}: ${err instanceof Error ? err.message : 'Gagal impor baris.'}`,
      );
    }
  }

  return result;
}

export async function importLraFromExcel(
  file: File,
  params: {
    fiscalYear: number;
    actorId: string | null;
    existingMaster: MasterKegiatanDpa[];
    existingLra: LraRekeningItem[];
    useLocal: boolean;
  },
): Promise<ExcelImportResult> {
  const { headers, rows } = await readWorksheetRows(file, ['LRA', 'Laporan Realisasi Anggaran']);

  const idxKodeKeg = findColumnIndex(headers, [
    'Kode Rekening Kegiatan',
    'No Kode Rekening DPA Kegiatan',
    'Kode Rekening DPA',
    'Kode DPA',
  ]);
  const idxSumber = findColumnIndex(headers, ['Sumber Anggaran', 'Sumber Dana']);
  const idxKodeSub = findColumnIndex(headers, [
    'Kode Rekening Sub Kegiatan',
    'Kode Sub Kegiatan',
    'Sub Kegiatan',
  ]);
  const idxUraian = findColumnIndex(headers, [
    'Nama Uraian Kegiatan',
    'Uraian Kegiatan',
    'Uraian Sub Kegiatan',
    'Uraian',
  ]);
  const idxPagu = findColumnIndex(headers, ['Pagu Anggaran (Rp)', 'Pagu Anggaran', 'Pagu']);

  if (idxKodeKeg === -1 || idxKodeSub === -1 || idxUraian === -1) {
    throw new Error(
      'Kolom wajib "Kode Rekening Kegiatan", "Kode Rekening Sub Kegiatan", dan "Nama Uraian Kegiatan" tidak ditemukan pada Excel.',
    );
  }

  const result: ExcelImportResult = { inserted: 0, updated: 0, skipped: 0, errors: [] };

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const kodeKeg = cellToText(row[idxKodeKeg]);
    const sumber = idxSumber >= 0 ? cellToText(row[idxSumber]) : '';
    const kodeSub = cellToText(row[idxKodeSub]);
    const uraian = cellToText(row[idxUraian]);
    const pagu = idxPagu >= 0 ? cellToNumber(row[idxPagu]) : 0;

    if (!kodeKeg || !kodeSub || !uraian) {
      result.skipped++;
      continue;
    }

    const master = params.existingMaster.find(
      (m) => m.kode_rekening_dpa.toLowerCase() === kodeKeg.toLowerCase(),
    );

    if (!master) {
      result.skipped++;
      result.errors.push(
        `Baris ${i + 2}: Kode Rekening Kegiatan "${kodeKeg}" belum ada di Database Master.`,
      );
      continue;
    }

    const finalSumber = sumber || master.sumber_anggaran || 'APBD';

    const existing = params.existingLra.find(
      (l) =>
        l.master_kegiatan_id === master.id &&
        l.kode_rekening_sub_kegiatan.toLowerCase() === kodeSub.toLowerCase() &&
        (l.sumber_anggaran || '').toLowerCase() === finalSumber.toLowerCase(),
    );

    try {
      await saveLraRekening(
        {
          id: existing?.id,
          fiscal_year: params.fiscalYear,
          master_kegiatan_id: master.id,
          kode_rekening_kegiatan: master.kode_rekening_dpa,
          sumber_anggaran: finalSumber,
          kode_rekening_sub_kegiatan: kodeSub,
          uraian_kegiatan: uraian,
          pagu_anggaran: pagu,
          actor_id: params.actorId,
        },
        params.useLocal,
      );
      if (existing) result.updated++;
      else result.inserted++;
    } catch (err) {
      result.skipped++;
      result.errors.push(
        `Baris ${i + 2}: ${err instanceof Error ? err.message : 'Gagal impor baris LRA.'}`,
      );
    }
  }

  return result;
}

export async function importBkuFromExcel(
  file: File,
  params: {
    fiscalYear: number;
    actorId: string | null;
    existingMaster: MasterKegiatanDpa[];
    existingLra: LraRekeningItem[];
    existingBku: BkuTransaksiItem[];
    useLocal: boolean;
  },
): Promise<ExcelImportResult> {
  const { headers, rows } = await readWorksheetRows(file, ['bku', 'Buku Kas Umum']);

  const idxTgl = findColumnIndex(headers, ['Tanggal LS', 'Tanggal Pembuatan LS', 'Tanggal']);
  const idxNoLs = findColumnIndex(headers, ['No LS (SIPD)', 'No LS', 'Nomor LS']);
  const idxBulan = findColumnIndex(headers, ['Bulan Kegiatan', 'Bulan']);
  const idxJenis = findColumnIndex(headers, ['Jenis Pembayaran', 'Jenis']);
  const idxSp2d = findColumnIndex(headers, ['No SP2D', 'SP2D']);
  const idxKodeKeg = findColumnIndex(headers, [
    'Kode Rekening DPA Kegiatan',
    'Kode Rekening Kegiatan',
    'Kode DPA',
  ]);
  const idxKodeSub = findColumnIndex(headers, [
    'Kode Rekening Sub Kegiatan',
    'Kode Sub Kegiatan',
  ]);
  const idxPagu = findColumnIndex(headers, ['Pagu Anggaran (Rp)', 'Pagu Anggaran', 'Pagu']);
  const idxCair = findColumnIndex(headers, [
    'Anggaran Dicairkan (Rp)',
    'Anggaran yang Dicairkan',
    'Anggaran Dicairkan',
    'Dicairkan',
    'Nominal',
  ]);
  const idxSaldo = findColumnIndex(headers, [
    'Saldo Kode Rekening (Rp)',
    'Saldo Kode Rekening Terkait',
    'Saldo Kode Rekening',
    'Saldo',
  ]);

  if (idxNoLs === -1 || idxKodeKeg === -1 || idxKodeSub === -1 || idxCair === -1) {
    throw new Error(
      'Kolom wajib BKU ("No LS", "Kode Rekening DPA Kegiatan", "Kode Rekening Sub Kegiatan", "Anggaran Dicairkan") tidak ditemukan pada Excel.',
    );
  }

  const result: ExcelImportResult = { inserted: 0, updated: 0, skipped: 0, errors: [] };
  const runningRealisasiByLra = new Map<string, number>();
  for (const b of params.existingBku) {
    runningRealisasiByLra.set(
      b.lra_item_id,
      (runningRealisasiByLra.get(b.lra_item_id) ?? 0) + b.anggaran_dicairkan,
    );
  }

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const noLs = cellToText(row[idxNoLs]);
    const kodeKeg = cellToText(row[idxKodeKeg]);
    const kodeSub = cellToText(row[idxKodeSub]);
    const cair = cellToNumber(row[idxCair]);

    if (!noLs || !kodeKeg || !kodeSub || cair <= 0) {
      result.skipped++;
      continue;
    }

    const master = params.existingMaster.find(
      (m) => m.kode_rekening_dpa.toLowerCase() === kodeKeg.toLowerCase(),
    );
    if (!master) {
      result.skipped++;
      result.errors.push(
        `Baris ${i + 2}: Kode DPA "${kodeKeg}" belum terdaftar di Database Master.`,
      );
      continue;
    }

    const lra = params.existingLra.find(
      (l) =>
        l.master_kegiatan_id === master.id &&
        l.kode_rekening_sub_kegiatan.toLowerCase() === kodeSub.toLowerCase(),
    );
    if (!lra) {
      result.skipped++;
      result.errors.push(
        `Baris ${i + 2}: Sub Kegiatan "${kodeSub}" pada DPA "${kodeKeg}" belum terdaftar di LRA.`,
      );
      continue;
    }

    const tanggalLs = idxTgl >= 0 ? cellToIsoDate(row[idxTgl]) : new Date().toISOString().slice(0, 10);
    const bulan = resolveBulanFromInput(
      idxBulan >= 0 ? cellToText(row[idxBulan]) : '',
      tanggalLs,
    );
    const jenis = resolveJenisPembayaran(idxJenis >= 0 ? cellToText(row[idxJenis]) : 'LS');
    const noSp2d = idxSp2d >= 0 ? cellToText(row[idxSp2d]) : '';
    const pagu = idxPagu >= 0 && cellToNumber(row[idxPagu]) > 0 ? cellToNumber(row[idxPagu]) : lra.pagu_anggaran;

    const prevRealisasi = runningRealisasiByLra.get(lra.id) ?? 0;
    const computedSaldo =
      idxSaldo >= 0 && cellToText(row[idxSaldo]) !== ''
        ? cellToNumber(row[idxSaldo])
        : pagu - prevRealisasi - cair;

    try {
      await saveBkuTransaksi(
        {
          fiscal_year: params.fiscalYear,
          tanggal_ls: tanggalLs,
          no_ls_sipd: noLs,
          bulan_kegiatan: bulan,
          jenis_pembayaran: jenis,
          no_sp2d: noSp2d,
          master_kegiatan_id: master.id,
          kode_rekening_dpa: master.kode_rekening_dpa,
          lra_item_id: lra.id,
          kode_rekening_sub_kegiatan: lra.kode_rekening_sub_kegiatan,
          uraian_sub_kegiatan: lra.uraian_kegiatan,
          pagu_anggaran: pagu,
          anggaran_dicairkan: cair,
          saldo_kode_rekening: computedSaldo,
          actor_id: params.actorId,
        },
        params.useLocal,
      );
      runningRealisasiByLra.set(lra.id, prevRealisasi + cair);
      result.inserted++;
    } catch (err) {
      result.skipped++;
      result.errors.push(
        `Baris ${i + 2}: ${err instanceof Error ? err.message : 'Gagal impor baris BKU.'}`,
      );
    }
  }

  return result;
}

export async function downloadWorkflowTemplateExcel(
  target: 'master' | 'lra' | 'bku',
): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SMART BENDA';

  if (target === 'master') {
    const ws = wb.addWorksheet('master');
    ws.columns = [
      { header: 'No', key: 'no', width: 6 },
      { header: 'Tahap DPA', key: 'tahap', width: 18 },
      { header: 'No Kode Rekening DPA Kegiatan', key: 'kode', width: 28 },
      { header: 'Nama Kegiatan', key: 'nama', width: 52 },
      { header: 'PPTK', key: 'pptk', width: 28 },
      { header: 'NIP PPTK', key: 'nip', width: 24 },
    ];
    ws.getRow(1).font = { bold: true };
    ws.addRow({
      no: 1,
      tahap: 'DPA Murni',
      kode: '02.2.01.0022',
      nama: 'Pengadaan Obat, Bahan Habis Pakai, Bahan Medis Habis Pakai, Vaksin, Makanan dan Minuman di Fasilitas Kesehatan',
      pptk: 'Ida Rosidah, SKM, M.H.Kes',
      nip: '198508172 201001 2 008',
    });
  } else if (target === 'lra') {
    const ws = wb.addWorksheet('LRA');
    ws.columns = [
      { header: 'No', key: 'no', width: 6 },
      { header: 'Kode Rekening Kegiatan', key: 'kodeKeg', width: 24 },
      { header: 'Sumber Anggaran', key: 'sumber', width: 18 },
      { header: 'Kode Rekening Sub Kegiatan', key: 'kodeSub', width: 26 },
      { header: 'Nama Uraian Kegiatan', key: 'uraian', width: 44 },
      { header: 'Pagu Anggaran (Rp)', key: 'pagu', width: 22 },
    ];
    ws.getRow(1).font = { bold: true };
    ws.addRow({
      no: 1,
      kodeKeg: '02.2.01.0022',
      sumber: 'DBHCHT',
      kodeSub: '5.1.02.01.01.0037',
      uraian: 'Belanja Obat-Obatan-Obat',
      pagu: 250000000,
    });
  } else {
    const ws = wb.addWorksheet('bku');
    ws.columns = [
      { header: 'No', key: 'no', width: 6 },
      { header: 'Tanggal LS', key: 'tanggal', width: 14 },
      { header: 'No LS (SIPD)', key: 'noLs', width: 44 },
      { header: 'Bulan Kegiatan', key: 'bulan', width: 16 },
      { header: 'Jenis Pembayaran', key: 'jenis', width: 18 },
      { header: 'No SP2D', key: 'sp2d', width: 42 },
      { header: 'Kode Rekening DPA Kegiatan', key: 'kodeKeg', width: 26 },
      { header: 'Kode Rekening Sub Kegiatan', key: 'kodeSub', width: 26 },
      { header: 'Pagu Anggaran (Rp)', key: 'pagu', width: 20 },
      { header: 'Anggaran Dicairkan (Rp)', key: 'cair', width: 22 },
      { header: 'Saldo Kode Rekening (Rp)', key: 'saldo', width: 22 },
    ];
    ws.getRow(1).font = { bold: true };
    ws.addRow({
      no: 1,
      tanggal: '2026-07-24',
      noLs: '32.72/03.0/000108/LS/1.02.0.00.0.00.01.0000/P2/5/2026',
      bulan: 'Juli',
      jenis: 'LS',
      sp2d: '32.72/04.0/000108/LS/1.02.0.00.0.00.01.0000/P2/7/2026',
      kodeKeg: '02.2.01.0022',
      kodeSub: '5.1.02.01.01.0037',
      pagu: 250000000,
      cair: 45245265,
      saldo: 204754735,
    });
  }

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Template_${target.toUpperCase()}_SMART_BENDA.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
