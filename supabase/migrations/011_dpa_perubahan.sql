-- ============================================================================
-- SMART BENDA - MIGRASI 011: DUKUNGAN DPA PERUBAHAN TANPA MENIMPA DPA MURNI
-- Menambahkan kolom tahap_dpa pada public.master_kegiatan_dpa dan memperbarui
-- constraint unik agar DPA Murni & DPA Perubahan dapat tersimpan berdampingan.
-- ============================================================================

ALTER TABLE public.master_kegiatan_dpa
  ADD COLUMN IF NOT EXISTS tahap_dpa text NOT NULL DEFAULT 'DPA Murni';

ALTER TABLE public.master_kegiatan_dpa
  DROP CONSTRAINT IF EXISTS master_kegiatan_dpa_fiscal_year_kode_rekening_dpa_sumber_ang_key;

ALTER TABLE public.master_kegiatan_dpa
  DROP CONSTRAINT IF EXISTS master_kegiatan_dpa_unique_tahap;

ALTER TABLE public.master_kegiatan_dpa
  ADD CONSTRAINT master_kegiatan_dpa_unique_tahap
  UNIQUE (fiscal_year, kode_rekening_dpa, sumber_anggaran, tahap_dpa);
