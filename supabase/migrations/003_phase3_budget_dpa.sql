-- ============================================================================
-- SMART BPP - FASE 3: MANAJEMEN ANGGARAN, IMPORT DPA STAGING, REVISI & ALOKASI
-- Jalankan setelah 001_phase1_schema.sql dan 002_phase2_integration.sql
-- ============================================================================

-- 1. PERLUASAN STATUS TRANSAKSI UNTUK SIKLUS REALISASI LENGKAP
ALTER TABLE public.transactions
  DROP CONSTRAINT IF EXISTS transactions_status_check;

ALTER TABLE public.transactions
  ADD CONSTRAINT transactions_status_check CHECK (
    status IN (
      'DRAFT',
      'DIAJUKAN',
      'DIKEMBALIKAN',
      'TERVERIFIKASI',
      'DISETUJUI',
      'DIBAYAR',
      'DIPERTANGGUNGJAWABKAN',
      'DIBUKUKAN',
      'DIBATALKAN'
    )
  );

-- Perbarui penjaga workflow transaksi agar mendukung status DISETUJUI, DIBAYAR, DIPERTANGGUNGJAWABKAN
CREATE OR REPLACE FUNCTION public.guard_transaction_workflow()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.status IN ('DISETUJUI', 'DIBAYAR', 'DIPERTANGGUNGJAWABKAN', 'DIBUKUKAN') AND NOT public.is_bpp() THEN
    RAISE EXCEPTION 'Transaksi yang sudah disetujui, dibayar, atau dibukukan tidak dapat diubah oleh PPTK.';
  END IF;

  IF NOT public.is_bpp() THEN
    IF NEW.status IN ('TERVERIFIKASI', 'DISETUJUI', 'DIBAYAR', 'DIPERTANGGUNGJAWABKAN', 'DIBUKUKAN', 'DIBATALKAN')
       AND NEW.status IS DISTINCT FROM OLD.status THEN
      RAISE EXCEPTION 'Hanya BPP yang berwenang memverifikasi, menyetujui, membukukan, atau membatalkan transaksi.';
    END IF;
    IF OLD.status NOT IN ('DRAFT', 'DIKEMBALIKAN') THEN
      RAISE EXCEPTION 'PPTK hanya dapat memperbaiki transaksi berstatus DRAFT atau DIKEMBALIKAN.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- 2. TABEL STAGING IMPORT DPA (HEADER BATCH)
CREATE TABLE IF NOT EXISTS public.dpa_import_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fiscal_year_id uuid NOT NULL REFERENCES public.fiscal_years(id) ON DELETE RESTRICT,
  file_name text NOT NULL,
  file_size bigint NOT NULL DEFAULT 0 CHECK (file_size >= 0),
  sheet_name text NOT NULL DEFAULT '',
  uploaded_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  uploaded_by_name text NOT NULL,
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  total_rows integer NOT NULL DEFAULT 0 CHECK (total_rows >= 0),
  valid_rows integer NOT NULL DEFAULT 0 CHECK (valid_rows >= 0),
  invalid_rows integer NOT NULL DEFAULT 0 CHECK (invalid_rows >= 0),
  duplicate_rows integer NOT NULL DEFAULT 0 CHECK (duplicate_rows >= 0),
  total_pagu numeric(18, 2) NOT NULL DEFAULT 0 CHECK (total_pagu >= 0),
  import_mode text NOT NULL CHECK (import_mode IN ('INSERT_ONLY', 'REVISION_UPSERT')) DEFAULT 'REVISION_UPSERT',
  status text NOT NULL CHECK (status IN ('STAGING', 'DISETUJUI', 'DITOLAK', 'SEBAGIAN_GAGAL')) DEFAULT 'STAGING',
  error_notes text NOT NULL DEFAULT '',
  column_mapping jsonb NOT NULL DEFAULT '{}'::jsonb,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. TABEL STAGING BARIS IMPORT DPA
CREATE TABLE IF NOT EXISTS public.dpa_import_rows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL REFERENCES public.dpa_import_batches(id) ON DELETE CASCADE,
  row_number integer NOT NULL,
  fiscal_year_value integer,
  funding_source_code text NOT NULL DEFAULT '',
  funding_source_name text NOT NULL DEFAULT '',
  program_code text NOT NULL DEFAULT '',
  program_name text NOT NULL DEFAULT '',
  activity_code text NOT NULL DEFAULT '',
  activity_name text NOT NULL DEFAULT '',
  sub_activity_code text NOT NULL DEFAULT '',
  sub_activity_name text NOT NULL DEFAULT '',
  account_code text NOT NULL DEFAULT '',
  account_name text NOT NULL DEFAULT '',
  item_description text NOT NULL DEFAULT '',
  volume numeric(14, 2) NOT NULL DEFAULT 1,
  unit text NOT NULL DEFAULT 'Paket',
  unit_price numeric(18, 2) NOT NULL DEFAULT 0,
  pagu_amount numeric(18, 2) NOT NULL DEFAULT 0,
  dedup_key text NOT NULL DEFAULT '',
  validation_status text NOT NULL CHECK (validation_status IN ('VALID', 'DUPLIKAT', 'ERROR')) DEFAULT 'VALID',
  validation_errors jsonb NOT NULL DEFAULT '[]'::jsonb,
  raw_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  applied_detail_id uuid REFERENCES public.budget_details(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (batch_id, row_number)
);

-- 4. PERLUASAN TABEL BUDGET_DETAILS UNTUK VERSIONING & ANTI-DUPLIKASI MULTI SUMBER DANA
ALTER TABLE public.budget_details
  ADD COLUMN IF NOT EXISTS revision_version integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS last_batch_id uuid REFERENCES public.dpa_import_batches(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS dedup_key text NOT NULL DEFAULT '';

ALTER TABLE public.budget_details
  DROP CONSTRAINT IF EXISTS budget_details_sub_activity_id_account_id_description_key;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'budget_details_unique_key'
  ) THEN
    ALTER TABLE public.budget_details
      ADD CONSTRAINT budget_details_unique_key
      UNIQUE (fiscal_year_id, funding_source_id, sub_activity_id, account_id, description);
  END IF;
END $$;

-- 5. TABEL RIWAYAT PERUBAHAN & REVISI ANGGARAN (IMMUTABLE)
CREATE TABLE IF NOT EXISTS public.budget_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fiscal_year_id uuid NOT NULL REFERENCES public.fiscal_years(id) ON DELETE RESTRICT,
  batch_id uuid REFERENCES public.dpa_import_batches(id) ON DELETE SET NULL,
  budget_detail_id uuid REFERENCES public.budget_details(id) ON DELETE SET NULL,
  sub_activity_id uuid REFERENCES public.sub_activities(id) ON DELETE SET NULL,
  account_id uuid REFERENCES public.budget_accounts(id) ON DELETE SET NULL,
  funding_source_id uuid REFERENCES public.funding_sources(id) ON DELETE SET NULL,
  revision_number integer NOT NULL DEFAULT 1,
  change_type text NOT NULL CHECK (
    change_type IN ('IMPORT_AWAL', 'PERGESERAN_PAGU', 'PENAMBAHAN', 'PERUBAHAN_DPA', 'KOREKSI_MANUAL')
  ),
  previous_pagu numeric(18, 2) NOT NULL DEFAULT 0,
  new_pagu numeric(18, 2) NOT NULL DEFAULT 0,
  delta_pagu numeric(18, 2) GENERATED ALWAYS AS (new_pagu - previous_pagu) STORED,
  reason text NOT NULL DEFAULT '',
  before_snapshot jsonb,
  after_snapshot jsonb,
  changed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  changed_by_name text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 6. TABEL ALOKASI INTERNAL ANGGARAN PER PPTK (TERPISAH DARI PAGU RESMI DPA)
CREATE TABLE IF NOT EXISTS public.pptk_budget_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fiscal_year_id uuid NOT NULL REFERENCES public.fiscal_years(id) ON DELETE RESTRICT,
  sub_activity_id uuid NOT NULL REFERENCES public.sub_activities(id) ON DELETE CASCADE,
  pptk_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  allocated_amount numeric(18, 2) NOT NULL DEFAULT 0 CHECK (allocated_amount >= 0),
  notes text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (sub_activity_id, pptk_id)
);

-- TRIGGER PENJAGA: TOTAL ALOKASI INTERNAL PPTK TIDAK BOLEH MELEBIHI PAGU RESMI DPA SUBKEGIATAN
CREATE OR REPLACE FUNCTION public.guard_pptk_allocation_cap()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  official_pagu numeric(18, 2);
  total_other numeric(18, 2);
BEGIN
  IF NEW.is_active = false THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(pagu_anggaran, 0) INTO official_pagu
  FROM public.sub_activities
  WHERE id = NEW.sub_activity_id;

  SELECT COALESCE(SUM(allocated_amount), 0) INTO total_other
  FROM public.pptk_budget_allocations
  WHERE sub_activity_id = NEW.sub_activity_id
    AND is_active = true
    AND id IS DISTINCT FROM NEW.id;

  IF (total_other + NEW.allocated_amount) > official_pagu THEN
    RAISE EXCEPTION 'Total alokasi internal PPTK (% + %) melebihi pagu resmi DPA subkegiatan (%).',
      total_other, NEW.allocated_amount, official_pagu;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_pptk_allocation_cap ON public.pptk_budget_allocations;
CREATE TRIGGER trg_guard_pptk_allocation_cap
BEFORE INSERT OR UPDATE ON public.pptk_budget_allocations
FOR EACH ROW EXECUTE FUNCTION public.guard_pptk_allocation_cap();

-- INDEKS PERFORMA FASE 3
CREATE INDEX IF NOT EXISTS idx_dpa_batches_fy ON public.dpa_import_batches(fiscal_year_id);
CREATE INDEX IF NOT EXISTS idx_dpa_batches_status ON public.dpa_import_batches(status);
CREATE INDEX IF NOT EXISTS idx_dpa_rows_batch ON public.dpa_import_rows(batch_id);
CREATE INDEX IF NOT EXISTS idx_budget_revisions_fy ON public.budget_revisions(fiscal_year_id);
CREATE INDEX IF NOT EXISTS idx_budget_revisions_sub ON public.budget_revisions(sub_activity_id);
CREATE INDEX IF NOT EXISTS idx_budget_revisions_created ON public.budget_revisions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pptk_alloc_sub ON public.pptk_budget_allocations(sub_activity_id);
CREATE INDEX IF NOT EXISTS idx_pptk_alloc_pptk ON public.pptk_budget_allocations(pptk_id);

-- TRIGGER UPDATED_AT
DROP TRIGGER IF EXISTS trg_dpa_import_batches_updated_at ON public.dpa_import_batches;
CREATE TRIGGER trg_dpa_import_batches_updated_at BEFORE UPDATE ON public.dpa_import_batches
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_pptk_budget_allocations_updated_at ON public.pptk_budget_allocations;
CREATE TRIGGER trg_pptk_budget_allocations_updated_at BEFORE UPDATE ON public.pptk_budget_allocations
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ============================================================================
-- RPC ATOMIK: PENYIMPANAN FINAL STAGING IMPORT DPA KE TABEL UTAMA
-- Menjamin atomisitas transaksi database, pencegahan duplikasi, & pencatatan revisi
-- ============================================================================
CREATE OR REPLACE FUNCTION public.commit_dpa_import_batch(
  target_batch_id uuid,
  commit_mode text DEFAULT 'REVISION_UPSERT',
  revision_note text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_batch public.dpa_import_batches%ROWTYPE;
  v_year_locked boolean;
  v_actor_id uuid;
  v_actor_email text;
  v_actor_role text;
  v_actor_name text;
  v_row public.dpa_import_rows%ROWTYPE;
  v_fs_id uuid;
  v_prog_id uuid;
  v_act_id uuid;
  v_sub_id uuid;
  v_acc_id uuid;
  v_detail public.budget_details%ROWTYPE;
  v_has_detail boolean;
  v_category text;
  v_rev_num integer;
  v_touched_subs uuid[] := ARRAY[]::uuid[];
  v_sub_iter uuid;
  v_inserted_count integer := 0;
  v_updated_count integer := 0;
  v_skipped_count integer := 0;
  v_sub_total numeric(18, 2);
BEGIN
  IF NOT public.is_bpp() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya BPP yang berwenang menyetujui dan menyimpan import DPA.';
  END IF;

  v_actor_id := auth.uid();
  SELECT email, role, full_name INTO v_actor_email, v_actor_role, v_actor_name
  FROM public.profiles
  WHERE id = v_actor_id;

  SELECT * INTO v_batch
  FROM public.dpa_import_batches
  WHERE id = target_batch_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Batch import DPA tidak ditemukan.';
  END IF;

  IF v_batch.status <> 'STAGING' THEN
    RAISE EXCEPTION 'Batch import ini sudah diproses dengan status %.', v_batch.status;
  END IF;

  SELECT is_locked INTO v_year_locked
  FROM public.fiscal_years
  WHERE id = v_batch.fiscal_year_id;

  IF COALESCE(v_year_locked, false) THEN
    RAISE EXCEPTION 'Tahun Anggaran terkait sedang terkunci dan tidak dapat menerima import DPA.';
  END IF;

  IF commit_mode NOT IN ('INSERT_ONLY', 'REVISION_UPSERT') THEN
    RAISE EXCEPTION 'Mode commit tidak valid: %', commit_mode;
  END IF;

  FOR v_row IN
    SELECT *
    FROM public.dpa_import_rows
    WHERE batch_id = target_batch_id
      AND validation_status = 'VALID'
    ORDER BY row_number ASC
  LOOP
    -- 1. Sumber Dana
    SELECT id INTO v_fs_id
    FROM public.funding_sources
    WHERE UPPER(code) = UPPER(TRIM(v_row.funding_source_code))
    LIMIT 1;

    IF v_fs_id IS NULL THEN
      INSERT INTO public.funding_sources (code, name, category, description, is_active, created_by)
      VALUES (
        UPPER(TRIM(v_row.funding_source_code)),
        COALESCE(NULLIF(TRIM(v_row.funding_source_name), ''), UPPER(TRIM(v_row.funding_source_code))),
        'APBD Murni',
        'Dibuat otomatis dari Import DPA',
        true,
        v_actor_id
      )
      RETURNING id INTO v_fs_id;
    END IF;

    -- 2. Program
    SELECT id INTO v_prog_id
    FROM public.programs
    WHERE fiscal_year_id = v_batch.fiscal_year_id
      AND code = TRIM(v_row.program_code)
    LIMIT 1;

    IF v_prog_id IS NULL THEN
      INSERT INTO public.programs (fiscal_year_id, code, name, bidang, created_by)
      VALUES (
        v_batch.fiscal_year_id,
        TRIM(v_row.program_code),
        COALESCE(NULLIF(TRIM(v_row.program_name), ''), 'Program ' || TRIM(v_row.program_code)),
        'Bidang Pelayanan Kesehatan',
        v_actor_id
      )
      RETURNING id INTO v_prog_id;
    ELSE
      UPDATE public.programs
      SET name = COALESCE(NULLIF(TRIM(v_row.program_name), ''), name)
      WHERE id = v_prog_id;
    END IF;

    -- 3. Kegiatan
    SELECT id INTO v_act_id
    FROM public.activities
    WHERE program_id = v_prog_id
      AND code = TRIM(v_row.activity_code)
    LIMIT 1;

    IF v_act_id IS NULL THEN
      INSERT INTO public.activities (program_id, code, name, created_by)
      VALUES (
        v_prog_id,
        TRIM(v_row.activity_code),
        COALESCE(NULLIF(TRIM(v_row.activity_name), ''), 'Kegiatan ' || TRIM(v_row.activity_code)),
        v_actor_id
      )
      RETURNING id INTO v_act_id;
    ELSE
      UPDATE public.activities
      SET name = COALESCE(NULLIF(TRIM(v_row.activity_name), ''), name)
      WHERE id = v_act_id;
    END IF;

    -- 4. Subkegiatan (pertahankan pptk_id & transaksi yang sudah ada)
    SELECT id INTO v_sub_id
    FROM public.sub_activities
    WHERE activity_id = v_act_id
      AND code = TRIM(v_row.sub_activity_code)
    LIMIT 1;

    IF v_sub_id IS NULL THEN
      INSERT INTO public.sub_activities (
        activity_id, funding_source_id, code, name, pagu_anggaran, is_active, created_by
      )
      VALUES (
        v_act_id,
        v_fs_id,
        TRIM(v_row.sub_activity_code),
        COALESCE(NULLIF(TRIM(v_row.sub_activity_name), ''), 'Subkegiatan ' || TRIM(v_row.sub_activity_code)),
        0,
        true,
        v_actor_id
      )
      RETURNING id INTO v_sub_id;
    ELSE
      UPDATE public.sub_activities
      SET name = COALESCE(NULLIF(TRIM(v_row.sub_activity_name), ''), name),
          is_active = true
      WHERE id = v_sub_id;
    END IF;

    IF NOT (v_sub_id = ANY(v_touched_subs)) THEN
      v_touched_subs := array_append(v_touched_subs, v_sub_id);
    END IF;

    -- 5. Rekening Belanja
    SELECT id INTO v_acc_id
    FROM public.budget_accounts
    WHERE code = TRIM(v_row.account_code)
    LIMIT 1;

    IF v_acc_id IS NULL THEN
      v_category := CASE
        WHEN TRIM(v_row.account_code) LIKE '5.1.01%' THEN 'Belanja Pegawai'
        WHEN TRIM(v_row.account_code) LIKE '5.2%' THEN 'Belanja Modal'
        WHEN LOWER(v_row.account_name) LIKE '%perjalanan dinas%' THEN 'Perjalanan Dinas'
        ELSE 'Belanja Barang dan Jasa'
      END;

      INSERT INTO public.budget_accounts (code, name, expense_category, description, is_active, created_by)
      VALUES (
        TRIM(v_row.account_code),
        COALESCE(NULLIF(TRIM(v_row.account_name), ''), 'Rekening ' || TRIM(v_row.account_code)),
        v_category,
        'Dibuat otomatis dari Import DPA',
        true,
        v_actor_id
      )
      RETURNING id INTO v_acc_id;
    END IF;

    -- 6. Rincian Anggaran (budget_details) dengan pengecekan duplikasi & riwayat revisi
    SELECT * INTO v_detail
    FROM public.budget_details
    WHERE fiscal_year_id = v_batch.fiscal_year_id
      AND funding_source_id = v_fs_id
      AND sub_activity_id = v_sub_id
      AND account_id = v_acc_id
      AND description = TRIM(v_row.item_description)
    LIMIT 1;

    v_has_detail := FOUND;

    IF NOT v_has_detail THEN
      INSERT INTO public.budget_details (
        fiscal_year_id,
        sub_activity_id,
        account_id,
        funding_source_id,
        description,
        volume,
        unit,
        unit_price,
        is_active,
        revision_version,
        last_batch_id,
        dedup_key,
        created_by
      )
      VALUES (
        v_batch.fiscal_year_id,
        v_sub_id,
        v_acc_id,
        v_fs_id,
        TRIM(v_row.item_description),
        CASE WHEN v_row.volume > 0 THEN v_row.volume ELSE 1 END,
        COALESCE(NULLIF(TRIM(v_row.unit), ''), 'Paket'),
        CASE
          WHEN v_row.volume > 0 AND v_row.unit_price > 0 AND ABS((v_row.volume * v_row.unit_price) - v_row.pagu_amount) <= 1
            THEN v_row.unit_price
          ELSE v_row.pagu_amount
        END,
        true,
        1,
        v_batch.id,
        v_row.dedup_key,
        v_actor_id
      )
      RETURNING * INTO v_detail;

      INSERT INTO public.budget_revisions (
        fiscal_year_id, batch_id, budget_detail_id, sub_activity_id, account_id, funding_source_id,
        revision_number, change_type, previous_pagu, new_pagu, reason,
        before_snapshot, after_snapshot, changed_by, changed_by_name
      )
      VALUES (
        v_batch.fiscal_year_id, v_batch.id, v_detail.id, v_sub_id, v_acc_id, v_fs_id,
        1, 'IMPORT_AWAL', 0, v_detail.total_amount,
        COALESCE(NULLIF(TRIM(revision_note), ''), 'Import DPA: ' || v_batch.file_name),
        NULL,
        jsonb_build_object(
          'description', v_detail.description,
          'volume', v_detail.volume,
          'unit', v_detail.unit,
          'unit_price', v_detail.unit_price,
          'total_amount', v_detail.total_amount
        ),
        v_actor_id,
        COALESCE(v_actor_name, v_actor_email)
      );

      v_inserted_count := v_inserted_count + 1;
    ELSE
      IF commit_mode = 'INSERT_ONLY' THEN
        v_skipped_count := v_skipped_count + 1;
      ELSE
        -- Mode REVISION_UPSERT: hanya revisi apabila nilai berubah
        IF ABS(COALESCE(v_detail.total_amount, 0) - v_row.pagu_amount) > 0.01 THEN
          SELECT COALESCE(MAX(revision_number), 1) + 1 INTO v_rev_num
          FROM public.budget_revisions
          WHERE budget_detail_id = v_detail.id;

          INSERT INTO public.budget_revisions (
            fiscal_year_id, batch_id, budget_detail_id, sub_activity_id, account_id, funding_source_id,
            revision_number, change_type, previous_pagu, new_pagu, reason,
            before_snapshot, after_snapshot, changed_by, changed_by_name
          )
          VALUES (
            v_batch.fiscal_year_id, v_batch.id, v_detail.id, v_sub_id, v_acc_id, v_fs_id,
            v_rev_num, 'PERUBAHAN_DPA', v_detail.total_amount, v_row.pagu_amount,
            COALESCE(NULLIF(TRIM(revision_note), ''), 'Perubahan DPA dari ' || v_batch.file_name),
            jsonb_build_object(
              'volume', v_detail.volume,
              'unit', v_detail.unit,
              'unit_price', v_detail.unit_price,
              'total_amount', v_detail.total_amount,
              'revision_version', v_detail.revision_version
            ),
            jsonb_build_object(
              'volume', CASE WHEN v_row.volume > 0 THEN v_row.volume ELSE 1 END,
              'unit', COALESCE(NULLIF(TRIM(v_row.unit), ''), 'Paket'),
              'unit_price', CASE
                WHEN v_row.volume > 0 AND v_row.unit_price > 0 AND ABS((v_row.volume * v_row.unit_price) - v_row.pagu_amount) <= 1
                  THEN v_row.unit_price
                ELSE v_row.pagu_amount
              END,
              'total_amount', v_row.pagu_amount,
              'revision_version', v_rev_num
            ),
            v_actor_id,
            COALESCE(v_actor_name, v_actor_email)
          );

          UPDATE public.budget_details
          SET volume = CASE WHEN v_row.volume > 0 THEN v_row.volume ELSE 1 END,
              unit = COALESCE(NULLIF(TRIM(v_row.unit), ''), 'Paket'),
              unit_price = CASE
                WHEN v_row.volume > 0 AND v_row.unit_price > 0 AND ABS((v_row.volume * v_row.unit_price) - v_row.pagu_amount) <= 1
                  THEN v_row.unit_price
                ELSE v_row.pagu_amount
              END,
              revision_version = v_rev_num,
              last_batch_id = v_batch.id,
              is_active = true
          WHERE id = v_detail.id;

          v_updated_count := v_updated_count + 1;
        ELSE
          v_skipped_count := v_skipped_count + 1;
        END IF;
      END IF;
    END IF;

    UPDATE public.dpa_import_rows
    SET applied_detail_id = v_detail.id
    WHERE id = v_row.id;
  END LOOP;

  -- Sinkronkan ulang pagu resmi sub_activities dari total budget_details aktif
  FOREACH v_sub_iter IN ARRAY v_touched_subs
  LOOP
    SELECT COALESCE(SUM(total_amount), 0) INTO v_sub_total
    FROM public.budget_details
    WHERE sub_activity_id = v_sub_iter AND is_active = true;

    UPDATE public.sub_activities
    SET pagu_anggaran = v_sub_total
    WHERE id = v_sub_iter;
  END LOOP;

  UPDATE public.dpa_import_batches
  SET status = 'DISETUJUI',
      import_mode = commit_mode,
      approved_by = v_actor_id,
      approved_at = now()
  WHERE id = target_batch_id;

  INSERT INTO public.audit_logs (
    actor_id, actor_email, actor_role, module, action, entity_type, entity_id, summary, before_data, after_data
  )
  VALUES (
    v_actor_id,
    v_actor_email,
    v_actor_role,
    'Import DPA',
    'COMMIT_DPA_BATCH',
    'dpa_import_batches',
    v_batch.id::text,
    format(
      'Menyetujui import DPA "%s" (%s baru, %s revisi, %s dilewati)',
      v_batch.file_name, v_inserted_count, v_updated_count, v_skipped_count
    ),
    jsonb_build_object('status', 'STAGING', 'file_name', v_batch.file_name),
    jsonb_build_object(
      'status', 'DISETUJUI',
      'inserted', v_inserted_count,
      'updated', v_updated_count,
      'skipped', v_skipped_count,
      'total_pagu', v_batch.total_pagu
    )
  );

  RETURN jsonb_build_object(
    'batch_id', v_batch.id,
    'inserted', v_inserted_count,
    'updated', v_updated_count,
    'skipped', v_skipped_count
  );
END;
$$;

-- ============================================================================
-- ROW LEVEL SECURITY (RLS) FASE 3
-- ============================================================================
ALTER TABLE public.dpa_import_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dpa_import_rows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.budget_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pptk_budget_allocations ENABLE ROW LEVEL SECURITY;

-- DPA Import Batches (Khusus BPP)
DROP POLICY IF EXISTS "dpa_batches_bpp_select" ON public.dpa_import_batches;
CREATE POLICY "dpa_batches_bpp_select" ON public.dpa_import_batches
FOR SELECT TO authenticated
USING (public.is_bpp());

DROP POLICY IF EXISTS "dpa_batches_bpp_insert" ON public.dpa_import_batches;
CREATE POLICY "dpa_batches_bpp_insert" ON public.dpa_import_batches
FOR INSERT TO authenticated
WITH CHECK (public.is_bpp() AND uploaded_by = auth.uid());

DROP POLICY IF EXISTS "dpa_batches_bpp_update" ON public.dpa_import_batches;
CREATE POLICY "dpa_batches_bpp_update" ON public.dpa_import_batches
FOR UPDATE TO authenticated
USING (public.is_bpp())
WITH CHECK (public.is_bpp());

-- DPA Import Rows (Khusus BPP)
DROP POLICY IF EXISTS "dpa_rows_bpp_select" ON public.dpa_import_rows;
CREATE POLICY "dpa_rows_bpp_select" ON public.dpa_import_rows
FOR SELECT TO authenticated
USING (public.is_bpp());

DROP POLICY IF EXISTS "dpa_rows_bpp_insert" ON public.dpa_import_rows;
CREATE POLICY "dpa_rows_bpp_insert" ON public.dpa_import_rows
FOR INSERT TO authenticated
WITH CHECK (public.is_bpp());

DROP POLICY IF EXISTS "dpa_rows_bpp_update" ON public.dpa_import_rows;
CREATE POLICY "dpa_rows_bpp_update" ON public.dpa_import_rows
FOR UPDATE TO authenticated
USING (public.is_bpp())
WITH CHECK (public.is_bpp());

-- Budget Revisions (BPP melihat semua, PPTK hanya melihat revisi subkegiatan miliknya; append-only)
DROP POLICY IF EXISTS "budget_revisions_select_scoped" ON public.budget_revisions;
CREATE POLICY "budget_revisions_select_scoped" ON public.budget_revisions
FOR SELECT TO authenticated
USING (
  public.is_bpp()
  OR (
    public.is_active_user()
    AND sub_activity_id IS NOT NULL
    AND public.is_assigned_to_sub_activity(sub_activity_id)
  )
);

DROP POLICY IF EXISTS "budget_revisions_bpp_insert" ON public.budget_revisions;
CREATE POLICY "budget_revisions_bpp_insert" ON public.budget_revisions
FOR INSERT TO authenticated
WITH CHECK (public.is_bpp());

-- PPTK Budget Allocations (BPP kelola penuh, PPTK baca alokasi miliknya / subkegiatannya)
DROP POLICY IF EXISTS "pptk_allocations_select_scoped" ON public.pptk_budget_allocations;
CREATE POLICY "pptk_allocations_select_scoped" ON public.pptk_budget_allocations
FOR SELECT TO authenticated
USING (
  public.is_bpp()
  OR (
    public.is_active_user()
    AND (pptk_id = auth.uid() OR public.is_assigned_to_sub_activity(sub_activity_id))
  )
);

DROP POLICY IF EXISTS "pptk_allocations_bpp_insert" ON public.pptk_budget_allocations;
CREATE POLICY "pptk_allocations_bpp_insert" ON public.pptk_budget_allocations
FOR INSERT TO authenticated
WITH CHECK (public.is_bpp());

DROP POLICY IF EXISTS "pptk_allocations_bpp_update" ON public.pptk_budget_allocations;
CREATE POLICY "pptk_allocations_bpp_update" ON public.pptk_budget_allocations
FOR UPDATE TO authenticated
USING (public.is_bpp())
WITH CHECK (public.is_bpp());

DROP POLICY IF EXISTS "pptk_allocations_bpp_delete" ON public.pptk_budget_allocations;
CREATE POLICY "pptk_allocations_bpp_delete" ON public.pptk_budget_allocations
FOR DELETE TO authenticated
USING (public.is_bpp());

-- ============================================================================
-- REALTIME PUBLICATION FASE 3
-- ============================================================================
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'dpa_import_batches',
    'dpa_import_rows',
    'budget_revisions',
    'pptk_budget_allocations'
  ]
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND tablename = tbl
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
    END IF;
  END LOOP;
END $$;
