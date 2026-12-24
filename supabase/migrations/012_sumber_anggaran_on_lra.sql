-- ============================================================================
-- SMART BENDA - MIGRASI 012: PEMINDAHAN SUMBER ANGGARAN KE LRA
-- Menambahkan kolom sumber_anggaran pada public.lra_rekening dan memperbarui
-- constraint unik master_kegiatan_dpa tanpa mewajibkan sumber_anggaran.
-- ============================================================================

ALTER TABLE public.lra_rekening
  ADD COLUMN IF NOT EXISTS sumber_anggaran text NOT NULL DEFAULT '';

ALTER TABLE public.master_kegiatan_dpa
  ALTER COLUMN sumber_anggaran SET DEFAULT '';

ALTER TABLE public.master_kegiatan_dpa
  DROP CONSTRAINT IF EXISTS master_kegiatan_dpa_unique_tahap;

ALTER TABLE public.master_kegiatan_dpa
  DROP CONSTRAINT IF EXISTS master_kegiatan_dpa_unique_kegiatan;

ALTER TABLE public.master_kegiatan_dpa
  ADD CONSTRAINT master_kegiatan_dpa_unique_kegiatan
  UNIQUE (fiscal_year, kode_rekening_dpa, tahap_dpa);
