-- ============================================================================
-- SMART BPP - FASE 2: INTEGRASI DATABASE, PENUGASAN PPTK, STORAGE & RLS LANJUTAN
-- Jalankan setelah 001_phase1_schema.sql pada Supabase Dashboard -> SQL Editor
-- ============================================================================

-- 1. PERLUASAN AUDIT LOGS (TAMBAH DATA SEBELUM & SESUDAH PERUBAHAN)
ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS module text NOT NULL DEFAULT 'Umum',
  ADD COLUMN IF NOT EXISTS before_data jsonb,
  ADD COLUMN IF NOT EXISTS after_data jsonb;

-- 2. TABEL PENUGASAN PPTK KE SUBKEGIATAN
CREATE TABLE IF NOT EXISTS public.user_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  sub_activity_id uuid NOT NULL REFERENCES public.sub_activities(id) ON DELETE CASCADE,
  fiscal_year_id uuid NOT NULL REFERENCES public.fiscal_years(id) ON DELETE RESTRICT,
  notes text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  assigned_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, sub_activity_id)
);

-- 3. TABEL MASTER REKENING BELANJA (KODE REKENING SUB RINCIAN OBJEK)
CREATE TABLE IF NOT EXISTS public.budget_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  expense_category text NOT NULL CHECK (
    expense_category IN (
      'Belanja Pegawai',
      'Belanja Barang dan Jasa',
      'Belanja Modal',
      'Perjalanan Dinas',
      'Lainnya'
    )
  ) DEFAULT 'Belanja Barang dan Jasa',
  description text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4. TABEL RINCIAN ANGGARAN (DPA PER SUBKEGIATAN & REKENING)
CREATE TABLE IF NOT EXISTS public.budget_details (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fiscal_year_id uuid NOT NULL REFERENCES public.fiscal_years(id) ON DELETE RESTRICT,
  sub_activity_id uuid NOT NULL REFERENCES public.sub_activities(id) ON DELETE RESTRICT,
  account_id uuid NOT NULL REFERENCES public.budget_accounts(id) ON DELETE RESTRICT,
  funding_source_id uuid NOT NULL REFERENCES public.funding_sources(id) ON DELETE RESTRICT,
  description text NOT NULL,
  volume numeric(14, 2) NOT NULL DEFAULT 1 CHECK (volume >= 0),
  unit text NOT NULL DEFAULT 'Paket',
  unit_price numeric(18, 2) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  total_amount numeric(18, 2) GENERATED ALWAYS AS (volume * unit_price) STORED,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (sub_activity_id, account_id, description)
);

-- 5. TABEL PENERIMAAN DANA BPP (UP / GU / TU)
CREATE TABLE IF NOT EXISTS public.fund_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fiscal_year_id uuid NOT NULL REFERENCES public.fiscal_years(id) ON DELETE RESTRICT,
  funding_source_id uuid NOT NULL REFERENCES public.funding_sources(id) ON DELETE RESTRICT,
  mechanism text NOT NULL CHECK (mechanism IN ('UP', 'GU', 'TU')),
  receipt_date date NOT NULL,
  sp2d_number text NOT NULL,
  bank_account text NOT NULL DEFAULT '',
  amount numeric(18, 2) NOT NULL CHECK (amount > 0),
  description text NOT NULL DEFAULT '',
  status text NOT NULL CHECK (status IN ('TERCATAT', 'BATAL')) DEFAULT 'TERCATAT',
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (fiscal_year_id, sp2d_number)
);

-- 6. TABEL TRANSAKSI BELANJA (UP/GU, TU, LS)
CREATE TABLE IF NOT EXISTS public.transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tx_number text NOT NULL UNIQUE,
  fiscal_year_id uuid NOT NULL REFERENCES public.fiscal_years(id) ON DELETE RESTRICT,
  sub_activity_id uuid NOT NULL REFERENCES public.sub_activities(id) ON DELETE RESTRICT,
  budget_detail_id uuid REFERENCES public.budget_details(id) ON DELETE SET NULL,
  account_id uuid NOT NULL REFERENCES public.budget_accounts(id) ON DELETE RESTRICT,
  funding_source_id uuid NOT NULL REFERENCES public.funding_sources(id) ON DELETE RESTRICT,
  pptk_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  tx_date date NOT NULL,
  expense_type text NOT NULL CHECK (
    expense_type IN (
      'Perjalanan Dinas',
      'ATK dan Bahan Habis Pakai',
      'Makan/Minum Rapat',
      'Honorarium',
      'Kegiatan/Program',
      'Jasa dan Lainnya',
      'Belanja Modal'
    )
  ),
  mechanism text NOT NULL CHECK (mechanism IN ('UP/GU', 'TU', 'LS')),
  description text NOT NULL,
  recipient_name text NOT NULL,
  gross_amount numeric(18, 2) NOT NULL CHECK (gross_amount > 0),
  tax_amount numeric(18, 2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  net_amount numeric(18, 2) GENERATED ALWAYS AS (gross_amount - tax_amount) STORED,
  payment_method text NOT NULL CHECK (payment_method IN ('Kas Tunai', 'Transfer Bank', 'LS BUD')) DEFAULT 'Transfer Bank',
  status text NOT NULL CHECK (
    status IN ('DRAFT', 'DIAJUKAN', 'DIKEMBALIKAN', 'TERVERIFIKASI', 'DIBUKUKAN', 'DIBATALKAN')
  ) DEFAULT 'DIAJUKAN',
  verifier_note text NOT NULL DEFAULT '',
  verified_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  verified_at timestamptz,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (tax_amount <= gross_amount)
);

-- 7. TABEL DOKUMEN SPJ
CREATE TABLE IF NOT EXISTS public.documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id uuid REFERENCES public.transactions(id) ON DELETE CASCADE,
  sub_activity_id uuid NOT NULL REFERENCES public.sub_activities(id) ON DELETE RESTRICT,
  uploaded_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  category text NOT NULL CHECK (
    category IN (
      'Surat Tugas',
      'Undangan',
      'Daftar Hadir',
      'Kuitansi',
      'Nota',
      'Invoice',
      'Bukti Transfer',
      'Bukti Pajak',
      'Laporan Kegiatan',
      'Dokumentasi Foto',
      'Dokumen Lain'
    )
  ),
  file_name text NOT NULL,
  storage_path text NOT NULL UNIQUE,
  mime_type text NOT NULL,
  file_size bigint NOT NULL CHECK (file_size > 0 AND file_size <= 10485760),
  verification_status text NOT NULL CHECK (
    verification_status IN ('MENUNGGU', 'TERVERIFIKASI', 'DIKEMBALIKAN')
  ) DEFAULT 'MENUNGGU',
  verifier_note text NOT NULL DEFAULT '',
  verified_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 8. TABEL CATATAN PAJAK
CREATE TABLE IF NOT EXISTS public.tax_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id uuid NOT NULL REFERENCES public.transactions(id) ON DELETE CASCADE,
  tax_type text NOT NULL,
  tax_base numeric(18, 2) NOT NULL DEFAULT 0 CHECK (tax_base >= 0),
  tax_rate numeric(6, 3) NOT NULL DEFAULT 0 CHECK (tax_rate >= 0),
  tax_amount numeric(18, 2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  withholding_number text NOT NULL DEFAULT '',
  collected_at date,
  deposited_at date,
  ntpn text NOT NULL DEFAULT '',
  status text NOT NULL CHECK (status IN ('BELUM_DISETOR', 'DISETOR')) DEFAULT 'BELUM_DISETOR',
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- INDEKS TAMBAHAN FASE 2
CREATE INDEX IF NOT EXISTS idx_user_assignments_user ON public.user_assignments(user_id);
CREATE INDEX IF NOT EXISTS idx_user_assignments_sub ON public.user_assignments(sub_activity_id);
CREATE INDEX IF NOT EXISTS idx_budget_details_sub ON public.budget_details(sub_activity_id);
CREATE INDEX IF NOT EXISTS idx_fund_receipts_fy ON public.fund_receipts(fiscal_year_id);
CREATE INDEX IF NOT EXISTS idx_transactions_fy ON public.transactions(fiscal_year_id);
CREATE INDEX IF NOT EXISTS idx_transactions_pptk ON public.transactions(pptk_id);
CREATE INDEX IF NOT EXISTS idx_transactions_sub ON public.transactions(sub_activity_id);
CREATE INDEX IF NOT EXISTS idx_documents_tx ON public.documents(transaction_id);
CREATE INDEX IF NOT EXISTS idx_documents_sub ON public.documents(sub_activity_id);
CREATE INDEX IF NOT EXISTS idx_tax_records_tx ON public.tax_records(transaction_id);

-- TRIGGER UPDATED_AT TABEL BARU
DROP TRIGGER IF EXISTS trg_user_assignments_updated_at ON public.user_assignments;
CREATE TRIGGER trg_user_assignments_updated_at BEFORE UPDATE ON public.user_assignments
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_budget_accounts_updated_at ON public.budget_accounts;
CREATE TRIGGER trg_budget_accounts_updated_at BEFORE UPDATE ON public.budget_accounts
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_budget_details_updated_at ON public.budget_details;
CREATE TRIGGER trg_budget_details_updated_at BEFORE UPDATE ON public.budget_details
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_fund_receipts_updated_at ON public.fund_receipts;
CREATE TRIGGER trg_fund_receipts_updated_at BEFORE UPDATE ON public.fund_receipts
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_transactions_updated_at ON public.transactions;
CREATE TRIGGER trg_transactions_updated_at BEFORE UPDATE ON public.transactions
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_documents_updated_at ON public.documents;
CREATE TRIGGER trg_documents_updated_at BEFORE UPDATE ON public.documents
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_tax_records_updated_at ON public.tax_records;
CREATE TRIGGER trg_tax_records_updated_at BEFORE UPDATE ON public.tax_records
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- FUNGSI CEK PENUGASAN PPTK (MENDUKUNG sub_activities.pptk_id DAN user_assignments)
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
        SELECT 1 FROM public.sub_activities sa
        WHERE sa.id = target_sub_id AND sa.pptk_id = auth.uid()
      )
      OR EXISTS (
        SELECT 1 FROM public.user_assignments ua
        WHERE ua.sub_activity_id = target_sub_id
          AND ua.user_id = auth.uid()
          AND ua.is_active = true
      )
    )
  );
$$;

-- PENJAGA WORKFLOW TRANSAKSI (PPTK TIDAK BOLEH VERIFIKASI/BUKUKAN/UBAH DATA DIBUKUKAN)
CREATE OR REPLACE FUNCTION public.guard_transaction_workflow()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.status = 'DIBUKUKAN' AND NOT public.is_bpp() THEN
    RAISE EXCEPTION 'Transaksi yang sudah dibukukan tidak dapat diubah oleh PPTK.';
  END IF;

  IF NOT public.is_bpp() THEN
    IF NEW.status IN ('TERVERIFIKASI', 'DIBUKUKAN', 'DIBATALKAN') AND NEW.status IS DISTINCT FROM OLD.status THEN
      RAISE EXCEPTION 'Hanya BPP yang berwenang memverifikasi, membukukan, atau membatalkan transaksi.';
    END IF;
    IF OLD.status NOT IN ('DRAFT', 'DIKEMBALIKAN') THEN
      RAISE EXCEPTION 'PPTK hanya dapat memperbaiki transaksi berstatus DRAFT atau DIKEMBALIKAN.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_transaction_workflow ON public.transactions;
CREATE TRIGGER trg_guard_transaction_workflow
BEFORE UPDATE ON public.transactions
FOR EACH ROW EXECUTE FUNCTION public.guard_transaction_workflow();

-- PENJAGA VERIFIKASI DOKUMEN (PPTK TIDAK BOLEH MEMVERIFIKASI DOKUMEN SENDIRI)
CREATE OR REPLACE FUNCTION public.guard_document_workflow()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_bpp() THEN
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
-- ROW LEVEL SECURITY (RLS) FASE 2
-- ============================================================================
ALTER TABLE public.user_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.budget_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.budget_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fund_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tax_records ENABLE ROW LEVEL SECURITY;

-- Perbarui policy sub_activities agar mengakui user_assignments
DROP POLICY IF EXISTS "sub_activities_select_scoped" ON public.sub_activities;
CREATE POLICY "sub_activities_select_scoped" ON public.sub_activities
FOR SELECT TO authenticated
USING (public.is_assigned_to_sub_activity(id));

-- User Assignments RLS
DROP POLICY IF EXISTS "user_assignments_select_scoped" ON public.user_assignments;
CREATE POLICY "user_assignments_select_scoped" ON public.user_assignments
FOR SELECT TO authenticated
USING (public.is_bpp() OR (public.is_active_user() AND user_id = auth.uid()));

DROP POLICY IF EXISTS "user_assignments_bpp_insert" ON public.user_assignments;
CREATE POLICY "user_assignments_bpp_insert" ON public.user_assignments
FOR INSERT TO authenticated
WITH CHECK (public.is_bpp());

DROP POLICY IF EXISTS "user_assignments_bpp_update" ON public.user_assignments;
CREATE POLICY "user_assignments_bpp_update" ON public.user_assignments
FOR UPDATE TO authenticated
USING (public.is_bpp())
WITH CHECK (public.is_bpp());

DROP POLICY IF EXISTS "user_assignments_bpp_delete" ON public.user_assignments;
CREATE POLICY "user_assignments_bpp_delete" ON public.user_assignments
FOR DELETE TO authenticated
USING (public.is_bpp());

-- Budget Accounts RLS
DROP POLICY IF EXISTS "budget_accounts_select_all" ON public.budget_accounts;
CREATE POLICY "budget_accounts_select_all" ON public.budget_accounts
FOR SELECT TO authenticated
USING (public.is_active_user());

DROP POLICY IF EXISTS "budget_accounts_bpp_insert" ON public.budget_accounts;
CREATE POLICY "budget_accounts_bpp_insert" ON public.budget_accounts
FOR INSERT TO authenticated
WITH CHECK (public.is_bpp());

DROP POLICY IF EXISTS "budget_accounts_bpp_update" ON public.budget_accounts;
CREATE POLICY "budget_accounts_bpp_update" ON public.budget_accounts
FOR UPDATE TO authenticated
USING (public.is_bpp())
WITH CHECK (public.is_bpp());

-- Budget Details RLS
DROP POLICY IF EXISTS "budget_details_select_scoped" ON public.budget_details;
CREATE POLICY "budget_details_select_scoped" ON public.budget_details
FOR SELECT TO authenticated
USING (public.is_assigned_to_sub_activity(sub_activity_id));

DROP POLICY IF EXISTS "budget_details_bpp_insert" ON public.budget_details;
CREATE POLICY "budget_details_bpp_insert" ON public.budget_details
FOR INSERT TO authenticated
WITH CHECK (public.is_bpp());

DROP POLICY IF EXISTS "budget_details_bpp_update" ON public.budget_details;
CREATE POLICY "budget_details_bpp_update" ON public.budget_details
FOR UPDATE TO authenticated
USING (public.is_bpp())
WITH CHECK (public.is_bpp());

-- Fund Receipts RLS (Khusus BPP)
DROP POLICY IF EXISTS "fund_receipts_bpp_select" ON public.fund_receipts;
CREATE POLICY "fund_receipts_bpp_select" ON public.fund_receipts
FOR SELECT TO authenticated
USING (public.is_bpp());

DROP POLICY IF EXISTS "fund_receipts_bpp_insert" ON public.fund_receipts;
CREATE POLICY "fund_receipts_bpp_insert" ON public.fund_receipts
FOR INSERT TO authenticated
WITH CHECK (public.is_bpp());

DROP POLICY IF EXISTS "fund_receipts_bpp_update" ON public.fund_receipts;
CREATE POLICY "fund_receipts_bpp_update" ON public.fund_receipts
FOR UPDATE TO authenticated
USING (public.is_bpp())
WITH CHECK (public.is_bpp());

-- Transactions RLS
DROP POLICY IF EXISTS "transactions_select_scoped" ON public.transactions;
CREATE POLICY "transactions_select_scoped" ON public.transactions
FOR SELECT TO authenticated
USING (
  public.is_bpp()
  OR (
    public.is_active_user()
    AND pptk_id = auth.uid()
    AND public.is_assigned_to_sub_activity(sub_activity_id)
  )
);

DROP POLICY IF EXISTS "transactions_insert_scoped" ON public.transactions;
CREATE POLICY "transactions_insert_scoped" ON public.transactions
FOR INSERT TO authenticated
WITH CHECK (
  public.is_bpp()
  OR (
    public.is_active_user()
    AND pptk_id = auth.uid()
    AND public.is_assigned_to_sub_activity(sub_activity_id)
    AND status IN ('DRAFT', 'DIAJUKAN')
  )
);

DROP POLICY IF EXISTS "transactions_update_scoped" ON public.transactions;
CREATE POLICY "transactions_update_scoped" ON public.transactions
FOR UPDATE TO authenticated
USING (
  public.is_bpp()
  OR (
    public.is_active_user()
    AND pptk_id = auth.uid()
    AND status IN ('DRAFT', 'DIKEMBALIKAN')
  )
)
WITH CHECK (
  public.is_bpp()
  OR (
    public.is_active_user()
    AND pptk_id = auth.uid()
    AND status IN ('DRAFT', 'DIAJUKAN')
  )
);

-- Documents RLS
DROP POLICY IF EXISTS "documents_select_scoped" ON public.documents;
CREATE POLICY "documents_select_scoped" ON public.documents
FOR SELECT TO authenticated
USING (
  public.is_bpp()
  OR (
    public.is_active_user()
    AND (
      uploaded_by = auth.uid()
      OR public.is_assigned_to_sub_activity(sub_activity_id)
    )
  )
);

DROP POLICY IF EXISTS "documents_insert_scoped" ON public.documents;
CREATE POLICY "documents_insert_scoped" ON public.documents
FOR INSERT TO authenticated
WITH CHECK (
  public.is_bpp()
  OR (
    public.is_active_user()
    AND uploaded_by = auth.uid()
    AND public.is_assigned_to_sub_activity(sub_activity_id)
  )
);

DROP POLICY IF EXISTS "documents_update_scoped" ON public.documents;
CREATE POLICY "documents_update_scoped" ON public.documents
FOR UPDATE TO authenticated
USING (
  public.is_bpp()
  OR (
    public.is_active_user()
    AND uploaded_by = auth.uid()
    AND verification_status IN ('MENUNGGU', 'DIKEMBALIKAN')
  )
)
WITH CHECK (
  public.is_bpp()
  OR (
    public.is_active_user()
    AND uploaded_by = auth.uid()
    AND verification_status = 'MENUNGGU'
  )
);

-- Tax Records RLS
DROP POLICY IF EXISTS "tax_records_select_scoped" ON public.tax_records;
CREATE POLICY "tax_records_select_scoped" ON public.tax_records
FOR SELECT TO authenticated
USING (
  public.is_bpp()
  OR EXISTS (
    SELECT 1 FROM public.transactions t
    WHERE t.id = tax_records.transaction_id AND t.pptk_id = auth.uid()
  )
);

DROP POLICY IF EXISTS "tax_records_bpp_insert" ON public.tax_records;
CREATE POLICY "tax_records_bpp_insert" ON public.tax_records
FOR INSERT TO authenticated
WITH CHECK (public.is_bpp());

DROP POLICY IF EXISTS "tax_records_bpp_update" ON public.tax_records;
CREATE POLICY "tax_records_bpp_update" ON public.tax_records
FOR UPDATE TO authenticated
USING (public.is_bpp())
WITH CHECK (public.is_bpp());

-- ============================================================================
-- SUPABASE STORAGE: BUCKET PRIVAT spj-documents & RLS
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'spj-documents',
  'spj-documents',
  false,
  10485760,
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 10485760,
  allowed_mime_types = ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

DROP POLICY IF EXISTS "spj_storage_select" ON storage.objects;
CREATE POLICY "spj_storage_select" ON storage.objects
FOR SELECT TO authenticated
USING (
  bucket_id = 'spj-documents'
  AND (
    public.is_bpp()
    OR (
      public.is_active_user()
      AND (
        owner = auth.uid()
        OR EXISTS (
          SELECT 1 FROM public.documents d
          WHERE d.storage_path = storage.objects.name
            AND public.is_assigned_to_sub_activity(d.sub_activity_id)
        )
      )
    )
  )
);

DROP POLICY IF EXISTS "spj_storage_insert" ON storage.objects;
CREATE POLICY "spj_storage_insert" ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'spj-documents'
  AND public.is_active_user()
  AND (storage.foldername(name))[1] = auth.uid()::text
);

DROP POLICY IF EXISTS "spj_storage_update" ON storage.objects;
CREATE POLICY "spj_storage_update" ON storage.objects
FOR UPDATE TO authenticated
USING (
  bucket_id = 'spj-documents'
  AND (public.is_bpp() OR (public.is_active_user() AND owner = auth.uid()))
);

DROP POLICY IF EXISTS "spj_storage_delete" ON storage.objects;
CREATE POLICY "spj_storage_delete" ON storage.objects
FOR DELETE TO authenticated
USING (
  bucket_id = 'spj-documents'
  AND public.is_bpp()
);

-- ============================================================================
-- REALTIME PUBLICATION FASE 2
-- ============================================================================
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'user_assignments',
    'budget_accounts',
    'budget_details',
    'fund_receipts',
    'transactions',
    'documents',
    'tax_records'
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
