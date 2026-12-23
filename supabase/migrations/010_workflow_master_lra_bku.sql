-- ============================================================================
-- SMART BENDA - MIGRASI 010: ALUR TERPADU MASTER DPA -> LRA -> BKU -> KUITANSI
-- Mencakup tabel:
--   1. public.master_kegiatan_dpa (Database Master Kegiatan DPA)
--   2. public.lra_rekening        (Laporan Realisasi Anggaran per Sub Kegiatan)
--   3. public.bku_transaksi       (Buku Kas Umum & Dasar Cetak Kuitansi)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. TABEL DATABASE MASTER KEGIATAN DPA
CREATE TABLE IF NOT EXISTS public.master_kegiatan_dpa (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fiscal_year integer NOT NULL DEFAULT 2026 CHECK (fiscal_year >= 2020 AND fiscal_year <= 2100),
  kode_rekening_dpa text NOT NULL,
  nama_kegiatan text NOT NULL,
  pptk_nama text NOT NULL DEFAULT '',
  pptk_nip text NOT NULL DEFAULT '',
  sumber_anggaran text NOT NULL DEFAULT '',
  bidang text NOT NULL DEFAULT 'Bidang Sumber Daya Kesehatan',
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (fiscal_year, kode_rekening_dpa, sumber_anggaran)
);

-- 2. TABEL LAPORAN REALISASI ANGGARAN (LRA)
CREATE TABLE IF NOT EXISTS public.lra_rekening (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fiscal_year integer NOT NULL DEFAULT 2026 CHECK (fiscal_year >= 2020 AND fiscal_year <= 2100),
  master_kegiatan_id uuid NOT NULL REFERENCES public.master_kegiatan_dpa(id) ON DELETE CASCADE,
  kode_rekening_kegiatan text NOT NULL,
  kode_rekening_sub_kegiatan text NOT NULL,
  uraian_kegiatan text NOT NULL,
  pagu_anggaran numeric(18, 2) NOT NULL DEFAULT 0 CHECK (pagu_anggaran >= 0),
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (master_kegiatan_id, kode_rekening_sub_kegiatan)
);

-- 3. TABEL BUKU KAS UMUM (BKU)
CREATE TABLE IF NOT EXISTS public.bku_transaksi (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  no_urut integer NOT NULL DEFAULT 1,
  fiscal_year integer NOT NULL DEFAULT 2026 CHECK (fiscal_year >= 2020 AND fiscal_year <= 2100),
  tanggal_ls date NOT NULL,
  no_ls_sipd text NOT NULL DEFAULT '',
  bulan_kegiatan text NOT NULL,
  jenis_pembayaran text NOT NULL CHECK (jenis_pembayaran IN ('LS', 'GU', 'UP/GU')) DEFAULT 'LS',
  no_sp2d text NOT NULL DEFAULT '',
  master_kegiatan_id uuid NOT NULL REFERENCES public.master_kegiatan_dpa(id) ON DELETE RESTRICT,
  kode_rekening_dpa text NOT NULL,
  lra_item_id uuid NOT NULL REFERENCES public.lra_rekening(id) ON DELETE RESTRICT,
  kode_rekening_sub_kegiatan text NOT NULL,
  uraian_sub_kegiatan text NOT NULL,
  pagu_anggaran numeric(18, 2) NOT NULL DEFAULT 0 CHECK (pagu_anggaran >= 0),
  anggaran_dicairkan numeric(18, 2) NOT NULL DEFAULT 0 CHECK (anggaran_dicairkan >= 0),
  saldo_kode_rekening numeric(18, 2) NOT NULL DEFAULT 0,
  catatan text NOT NULL DEFAULT '',
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_master_kegiatan_dpa_fy ON public.master_kegiatan_dpa(fiscal_year);
CREATE INDEX IF NOT EXISTS idx_lra_rekening_master ON public.lra_rekening(master_kegiatan_id);
CREATE INDEX IF NOT EXISTS idx_bku_transaksi_lra ON public.bku_transaksi(lra_item_id);
CREATE INDEX IF NOT EXISTS idx_bku_transaksi_tanggal ON public.bku_transaksi(tanggal_ls);

-- Trigger updated_at otomatis
CREATE OR REPLACE FUNCTION public.touch_workflow_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_master_kegiatan_dpa_updated_at ON public.master_kegiatan_dpa;
CREATE TRIGGER trg_master_kegiatan_dpa_updated_at
  BEFORE UPDATE ON public.master_kegiatan_dpa
  FOR EACH ROW EXECUTE FUNCTION public.touch_workflow_updated_at();

DROP TRIGGER IF EXISTS trg_lra_rekening_updated_at ON public.lra_rekening;
CREATE TRIGGER trg_lra_rekening_updated_at
  BEFORE UPDATE ON public.lra_rekening
  FOR EACH ROW EXECUTE FUNCTION public.touch_workflow_updated_at();

DROP TRIGGER IF EXISTS trg_bku_transaksi_updated_at ON public.bku_transaksi;
CREATE TRIGGER trg_bku_transaksi_updated_at
  BEFORE UPDATE ON public.bku_transaksi
  FOR EACH ROW EXECUTE FUNCTION public.touch_workflow_updated_at();

-- Row Level Security (RLS)
ALTER TABLE public.master_kegiatan_dpa ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lra_rekening ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bku_transaksi ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "master_kegiatan_dpa_authenticated_all" ON public.master_kegiatan_dpa;
CREATE POLICY "master_kegiatan_dpa_authenticated_all"
  ON public.master_kegiatan_dpa
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "lra_rekening_authenticated_all" ON public.lra_rekening;
CREATE POLICY "lra_rekening_authenticated_all"
  ON public.lra_rekening
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "bku_transaksi_authenticated_all" ON public.bku_transaksi;
CREATE POLICY "bku_transaksi_authenticated_all"
  ON public.bku_transaksi
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- Publikasi Realtime
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'master_kegiatan_dpa'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.master_kegiatan_dpa;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'lra_rekening'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.lra_rekening;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'bku_transaksi'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.bku_transaksi;
    END IF;
  END IF;
END $$;
