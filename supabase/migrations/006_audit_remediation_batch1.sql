-- ============================================================================
-- SMART BPP - FASE AUDIT REMEDIATION BATCH 1 (KEAMANAN & HAK AKSES)
-- Mencakup: C-02 (Hardening SECURITY DEFINER RPC), H-01 (Proteksi Storage &
-- Dokumen Terverifikasi), H-08 (Pencabutan Akses PPTK & Sinkronisasi pptk_id)
-- Jalankan setelah 001, 002, 003, 004, dan 005 pada Supabase SQL Editor.
-- Idempoten: aman dijalankan ulang.
-- ============================================================================

-- ============================================================================
-- 1. C-02: HARDENING FUNGSI HELPER PEMBUKUAN (SECURITY DEFINER)
-- Memastikan fungsi internal hanya dapat dipanggil oleh BPP aktif sesuai
-- bidangnya (atau service_role / maintenance SQL editor) dan mencabut hak
-- EXECUTE langsung dari PUBLIC, anon, serta authenticated.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.ensure_open_bookkeeping_period(
  target_fy_id uuid,
  target_date date,
  target_bidang text DEFAULT 'Bidang Pelayanan Kesehatan'
)
RETURNS public.bookkeeping_periods
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_year integer;
  v_month integer;
  v_code text;
  v_label text;
  v_period public.bookkeeping_periods%ROWTYPE;
  v_months text[] := ARRAY['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND NOT (auth.uid() IS NULL AND session_user = 'postgres')
     AND NOT public.is_bpp_in_bidang(target_bidang) THEN
    RAISE EXCEPTION 'Akses ditolak: hanya BPP aktif pada bidang terkait yang dapat membuka periode pembukuan.';
  END IF;

  v_year := EXTRACT(YEAR FROM target_date)::integer;
  v_month := EXTRACT(MONTH FROM target_date)::integer;
  v_code := format('%s-%s', v_year, lpad(v_month::text, 2, '0'));
  v_label := format('%s %s', v_months[v_month], v_year);

  SELECT * INTO v_period
  FROM public.bookkeeping_periods
  WHERE fiscal_year_id = target_fy_id
    AND bidang = target_bidang
    AND period_year = v_year
    AND period_month = v_month
  FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.bookkeeping_periods (
      fiscal_year_id, bidang, period_year, period_month, period_code, period_label, status, created_by
    )
    VALUES (
      target_fy_id, target_bidang, v_year, v_month, v_code, v_label, 'TERBUKA', auth.uid()
    )
    RETURNING * INTO v_period;
  END IF;

  IF v_period.status = 'DITUTUP' THEN
    RAISE EXCEPTION 'Periode pembukuan % sudah ditutup dan dikunci. Tidak dapat memposting atau mengoreksi pembukuan pada periode ini.', v_period.period_label;
  END IF;

  RETURN v_period;
END;
$$;

CREATE OR REPLACE FUNCTION public.recompute_book_running_balances(
  target_fy_id uuid,
  target_bidang text,
  target_book_type text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_opening numeric(18, 2) := 0;
  v_running numeric(18, 2) := 0;
  rec RECORD;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND NOT (auth.uid() IS NULL AND session_user = 'postgres')
     AND NOT public.is_bpp_in_bidang(target_bidang) THEN
    RAISE EXCEPTION 'Akses ditolak: hanya BPP aktif pada bidang terkait yang dapat menghitung ulang saldo berjalan.';
  END IF;

  IF target_book_type = 'BANK' THEN
    SELECT COALESCE(SUM(opening_balance), 0) INTO v_opening
    FROM public.bank_accounts
    WHERE bidang = target_bidang AND is_active = true
      AND (fiscal_year_id IS NULL OR fiscal_year_id = target_fy_id);
  ELSIF target_book_type = 'KAS_TUNAI' THEN
    SELECT COALESCE(SUM(opening_balance), 0) INTO v_opening
    FROM public.cash_accounts
    WHERE bidang = target_bidang AND is_active = true
      AND (fiscal_year_id IS NULL OR fiscal_year_id = target_fy_id);
  ELSIF target_book_type = 'BKU' THEN
    SELECT COALESCE(SUM(opening_balance), 0) INTO v_opening
    FROM (
      SELECT opening_balance FROM public.bank_accounts WHERE bidang = target_bidang AND is_active = true AND (fiscal_year_id IS NULL OR fiscal_year_id = target_fy_id)
      UNION ALL
      SELECT opening_balance FROM public.cash_accounts WHERE bidang = target_bidang AND is_active = true AND (fiscal_year_id IS NULL OR fiscal_year_id = target_fy_id)
    ) ob;
  END IF;

  v_running := v_opening;

  FOR rec IN
    SELECT id, receipt_amount, expense_amount, event_type
    FROM public.bookkeeping_entries
    WHERE fiscal_year_id = target_fy_id
      AND bidang = target_bidang
      AND book_type = target_book_type
    ORDER BY entry_date ASC, sequence_no ASC, created_at ASC
  LOOP
    IF target_book_type IN ('BKU', 'BANK', 'KAS_TUNAI', 'PAJAK') THEN
      v_running := v_running + rec.receipt_amount - rec.expense_amount;
    ELSIF target_book_type = 'PANJAR' THEN
      v_running := v_running + rec.expense_amount - rec.receipt_amount;
    ELSE
      v_running := v_running + rec.expense_amount - rec.receipt_amount;
    END IF;

    UPDATE public.bookkeeping_entries
    SET running_balance = v_running
    WHERE id = rec.id;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.insert_bookkeeping_row(
  p_batch_id uuid,
  p_fy_id uuid,
  p_period_id uuid,
  p_bidang text,
  p_book_type text,
  p_event_type text,
  p_source_type text,
  p_source_id uuid,
  p_source_number text,
  p_entry_date date,
  p_proof_number text,
  p_description text,
  p_tx_kind text,
  p_mechanism text,
  p_payment_method text,
  p_funding_source_id uuid,
  p_sub_activity_id uuid,
  p_account_id uuid,
  p_bank_account_id uuid,
  p_cash_account_id uuid,
  p_tax_record_id uuid,
  p_advance_id uuid,
  p_receipt_amount numeric,
  p_expense_amount numeric,
  p_is_ls_non_cash boolean DEFAULT false,
  p_is_cash_shift boolean DEFAULT false,
  p_reversal_of_entry_id uuid DEFAULT NULL,
  p_correction_reason text DEFAULT ''
)
RETURNS public.bookkeeping_entries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_seq integer;
  v_code text;
  v_row public.bookkeeping_entries%ROWTYPE;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND NOT (auth.uid() IS NULL AND session_user = 'postgres')
     AND NOT public.is_bpp_in_bidang(p_bidang) THEN
    RAISE EXCEPTION 'Akses ditolak: hanya BPP aktif pada bidang terkait yang dapat menyisipkan baris pembukuan.';
  END IF;

  SELECT COALESCE(MAX(sequence_no), 0) + 1 INTO v_seq
  FROM public.bookkeeping_entries
  WHERE fiscal_year_id = p_fy_id
    AND bidang = p_bidang
    AND book_type = p_book_type;

  v_code := format(
    'BK-%s-%s-%s',
    CASE p_book_type
      WHEN 'BKU' THEN 'BKU'
      WHEN 'BANK' THEN 'BNK'
      WHEN 'KAS_TUNAI' THEN 'KAS'
      WHEN 'PAJAK' THEN 'PJK'
      WHEN 'PANJAR' THEN 'PJR'
      ELSE 'SRO'
    END,
    to_char(p_entry_date, 'YYYYMM'),
    lpad(v_seq::text, 5, '0')
  );

  INSERT INTO public.bookkeeping_entries (
    batch_id, sequence_no, entry_code, fiscal_year_id, period_id, bidang,
    book_type, event_type, source_type, source_id, source_number,
    entry_date, proof_number, description, transaction_kind, mechanism,
    payment_method, funding_source_id, sub_activity_id, account_id,
    bank_account_id, cash_account_id, tax_record_id, advance_id,
    receipt_amount, expense_amount, running_balance,
    is_ls_non_cash, is_cash_shift, reversal_of_entry_id, correction_reason, posted_by
  )
  VALUES (
    p_batch_id, v_seq, v_code, p_fy_id, p_period_id, p_bidang,
    p_book_type, p_event_type, p_source_type, p_source_id, COALESCE(p_source_number, ''),
    p_entry_date, COALESCE(p_proof_number, ''), p_description, p_tx_kind, p_mechanism,
    COALESCE(p_payment_method, ''), p_funding_source_id, p_sub_activity_id, p_account_id,
    p_bank_account_id, p_cash_account_id, p_tax_record_id, p_advance_id,
    COALESCE(p_receipt_amount, 0), COALESCE(p_expense_amount, 0), 0,
    COALESCE(p_is_ls_non_cash, false), COALESCE(p_is_cash_shift, false), p_reversal_of_entry_id, COALESCE(p_correction_reason, ''), auth.uid()
  )
  RETURNING * INTO v_row;

  PERFORM public.recompute_book_running_balances(p_fy_id, p_bidang, p_book_type);

  SELECT * INTO v_row FROM public.bookkeeping_entries WHERE id = v_row.id;
  RETURN v_row;
END;
$$;

-- Cabut hak eksekusi langsung dari PUBLIC, anon, dan authenticated
REVOKE EXECUTE ON FUNCTION public.ensure_open_bookkeeping_period(uuid, date, text)
  FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.recompute_book_running_balances(uuid, text, text)
  FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.insert_bookkeeping_row(
  uuid, uuid, uuid, text, text, text, text, uuid, text, date, text, text, text, text, text,
  uuid, uuid, uuid, uuid, uuid, uuid, uuid, numeric, numeric, boolean, boolean, uuid, text
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.ensure_open_bookkeeping_period(uuid, date, text)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.recompute_book_running_balances(uuid, text, text)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.insert_bookkeeping_row(
  uuid, uuid, uuid, text, text, text, text, uuid, text, date, text, text, text, text, text,
  uuid, uuid, uuid, uuid, uuid, uuid, uuid, numeric, numeric, boolean, boolean, uuid, text
) TO service_role;

-- ============================================================================
-- 2. H-01: PROTEKSI STORAGE SPJ & STATUS DOKUMEN TERVERIFIKASI
-- PPTK mengunggah revisi ke path versi baru (upsert: false), sehingga tidak
-- memerlukan izin UPDATE/DELETE pada storage.objects. Path upload juga dibatasi
-- ke subkegiatan yang ditugaskan kepada pengguna.
-- ============================================================================

DROP POLICY IF EXISTS "spj_storage_insert" ON storage.objects;
CREATE POLICY "spj_storage_insert" ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'spj-documents'
  AND public.is_active_user()
  AND (storage.foldername(name))[1] = auth.uid()::text
  AND (
    public.is_bpp()
    OR (
      (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      AND public.is_assigned_to_sub_activity(((storage.foldername(name))[2])::uuid)
    )
  )
);

DROP POLICY IF EXISTS "spj_storage_update" ON storage.objects;
CREATE POLICY "spj_storage_update" ON storage.objects
FOR UPDATE TO authenticated
USING (
  bucket_id = 'spj-documents'
  AND public.is_bpp()
)
WITH CHECK (
  bucket_id = 'spj-documents'
  AND public.is_bpp()
);

DROP POLICY IF EXISTS "spj_storage_delete" ON storage.objects;
CREATE POLICY "spj_storage_delete" ON storage.objects
FOR DELETE TO authenticated
USING (
  bucket_id = 'spj-documents'
  AND public.is_bpp()
);

-- Selaraskan RLS documents_update_scoped dengan status revisi Fase 4 dan kunci dokumen terverifikasi
DROP POLICY IF EXISTS "documents_update_scoped" ON public.documents;
CREATE POLICY "documents_update_scoped" ON public.documents
FOR UPDATE TO authenticated
USING (
  public.is_bpp()
  OR (
    public.is_active_user()
    AND uploaded_by = auth.uid()
    AND verification_status IN ('MENUNGGU', 'DIKEMBALIKAN', 'PERLU_PERBAIKAN', 'TIDAK_SESUAI')
    AND public.is_assigned_to_sub_activity(sub_activity_id)
  )
)
WITH CHECK (
  public.is_bpp()
  OR (
    public.is_active_user()
    AND uploaded_by = auth.uid()
    AND verification_status = 'MENUNGGU'
    AND public.is_assigned_to_sub_activity(sub_activity_id)
  )
);

-- Pastikan trigger guard_document_workflow selalu aktif pada public.documents
CREATE OR REPLACE FUNCTION public.guard_document_workflow()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_bpp() THEN
    IF OLD.verification_status IN ('TERVERIFIKASI', 'LENGKAP') THEN
      RAISE EXCEPTION 'Dokumen SPJ yang sudah diverifikasi tidak dapat diubah atau ditimpa oleh PPTK.';
    END IF;
    IF NEW.verification_status IS DISTINCT FROM OLD.verification_status
       AND NEW.verification_status <> 'MENUNGGU' THEN
      RAISE EXCEPTION 'Hanya BPP yang berwenang memverifikasi atau mengembalikan dokumen SPJ.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_document_workflow ON public.documents;
CREATE TRIGGER trg_guard_document_workflow
BEFORE UPDATE ON public.documents
FOR EACH ROW EXECUTE FUNCTION public.guard_document_workflow();

-- ============================================================================
-- 3. H-08: PENCABUTAN AKSES PPTK & SINKRONISASI sub_activities.pptk_id
-- Saat penugasan dinonaktifkan/dihapus atau profil dinonaktifkan, akses RLS
-- PPTK dicabut seketika dan kolom sub_activities.pptk_id disinkronkan.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_assigned_to_sub_activity(target_sub_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_bpp() OR (
    public.is_active_user() AND (
      EXISTS (
        SELECT 1 FROM public.user_assignments ua
        WHERE ua.sub_activity_id = target_sub_id
          AND ua.user_id = auth.uid()
          AND ua.is_active = true
      )
      OR (
        EXISTS (
          SELECT 1 FROM public.sub_activities sa
          WHERE sa.id = target_sub_id
            AND sa.pptk_id = auth.uid()
        )
        AND NOT EXISTS (
          SELECT 1 FROM public.user_assignments ua
          WHERE ua.sub_activity_id = target_sub_id
            AND ua.user_id = auth.uid()
            AND ua.is_active = false
        )
      )
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.sync_sub_activity_pptk_on_assignment_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_replacement_user_id uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.is_active = true THEN
      UPDATE public.sub_activities
      SET pptk_id = NEW.user_id
      WHERE id = NEW.sub_activity_id
        AND pptk_id IS NULL;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.is_active = true AND (OLD.is_active = false OR OLD.sub_activity_id IS DISTINCT FROM NEW.sub_activity_id) THEN
      UPDATE public.sub_activities
      SET pptk_id = NEW.user_id
      WHERE id = NEW.sub_activity_id
        AND pptk_id IS NULL;
    END IF;

    IF OLD.is_active = true AND (NEW.is_active = false OR OLD.sub_activity_id IS DISTINCT FROM NEW.sub_activity_id OR OLD.user_id IS DISTINCT FROM NEW.user_id) THEN
      SELECT ua.user_id INTO v_replacement_user_id
      FROM public.user_assignments ua
      WHERE ua.sub_activity_id = OLD.sub_activity_id
        AND ua.is_active = true
      ORDER BY ua.created_at ASC
      LIMIT 1;

      UPDATE public.sub_activities
      SET pptk_id = v_replacement_user_id
      WHERE id = OLD.sub_activity_id
        AND pptk_id = OLD.user_id;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    SELECT ua.user_id INTO v_replacement_user_id
    FROM public.user_assignments ua
    WHERE ua.sub_activity_id = OLD.sub_activity_id
      AND ua.is_active = true
    ORDER BY ua.created_at ASC
    LIMIT 1;

    UPDATE public.sub_activities
    SET pptk_id = v_replacement_user_id
    WHERE id = OLD.sub_activity_id
      AND pptk_id = OLD.user_id;
    RETURN OLD;
  END IF;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_sub_activity_pptk ON public.user_assignments;
CREATE TRIGGER trg_sync_sub_activity_pptk
AFTER INSERT OR UPDATE OR DELETE ON public.user_assignments
FOR EACH ROW EXECUTE FUNCTION public.sync_sub_activity_pptk_on_assignment_change();

CREATE OR REPLACE FUNCTION public.revoke_pptk_assignments_on_deactivate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.is_active = true AND NEW.is_active = false THEN
    UPDATE public.user_assignments
    SET is_active = false
    WHERE user_id = NEW.id
      AND is_active = true;

    UPDATE public.sub_activities sa
    SET pptk_id = (
      SELECT ua.user_id
      FROM public.user_assignments ua
      WHERE ua.sub_activity_id = sa.id
        AND ua.is_active = true
        AND ua.user_id <> NEW.id
      ORDER BY ua.created_at ASC
      LIMIT 1
    )
    WHERE sa.pptk_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_revoke_pptk_on_deactivate ON public.profiles;
CREATE TRIGGER trg_revoke_pptk_on_deactivate
AFTER UPDATE OF is_active ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.revoke_pptk_assignments_on_deactivate();

-- Backfill: bersihkan pptk_id yang mengarah ke profil nonaktif atau penugasan yang telah dicabut
UPDATE public.sub_activities sa
SET pptk_id = (
  SELECT ua.user_id
  FROM public.user_assignments ua
  JOIN public.profiles p ON p.id = ua.user_id AND p.is_active = true
  WHERE ua.sub_activity_id = sa.id
    AND ua.is_active = true
  ORDER BY ua.created_at ASC
  LIMIT 1
)
WHERE sa.pptk_id IS NOT NULL
  AND (
    EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = sa.pptk_id AND p.is_active = false)
    OR (
      EXISTS (
        SELECT 1 FROM public.user_assignments ua
        WHERE ua.sub_activity_id = sa.id
          AND ua.user_id = sa.pptk_id
          AND ua.is_active = false
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.user_assignments ua
        WHERE ua.sub_activity_id = sa.id
          AND ua.user_id = sa.pptk_id
          AND ua.is_active = true
      )
    )
  );
