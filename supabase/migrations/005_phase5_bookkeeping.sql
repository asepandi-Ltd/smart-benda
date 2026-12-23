-- ============================================================================
-- SMART BPP - FASE 5: SISTEM PEMBUKUAN BENDAHARA PENGELUARAN PEMBANTU (BPP)
-- Acuan Regulasi: PP No. 12 Tahun 2019 & Permendagri No. 77 Tahun 2020
-- Jalankan setelah 001, 002, 003, dan 004 pada Supabase Dashboard -> SQL Editor
-- ============================================================================

-- 1. FUNGSI KEAMANAN BIDANG BPP
CREATE OR REPLACE FUNCTION public.current_user_bidang()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT bidang FROM public.profiles WHERE id = auth.uid() LIMIT 1),
    'Bidang Pelayanan Kesehatan'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_bpp_in_bidang(target_bidang text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_bpp() AND (
    COALESCE(NULLIF(trim(target_bidang), ''), public.current_user_bidang()) = public.current_user_bidang()
  );
$$;

-- 2. MASTER REKENING BANK BPP
CREATE TABLE IF NOT EXISTS public.bank_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fiscal_year_id uuid REFERENCES public.fiscal_years(id) ON DELETE RESTRICT,
  funding_source_id uuid REFERENCES public.funding_sources(id) ON DELETE SET NULL,
  bidang text NOT NULL DEFAULT 'Bidang Pelayanan Kesehatan',
  account_code text NOT NULL,
  bank_name text NOT NULL,
  account_number text NOT NULL,
  account_holder text NOT NULL,
  opening_balance numeric(18, 2) NOT NULL DEFAULT 0 CHECK (opening_balance >= 0),
  is_default boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  notes text NOT NULL DEFAULT '',
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_number, bidang)
);

-- 3. MASTER KAS TUNAI BPP
CREATE TABLE IF NOT EXISTS public.cash_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fiscal_year_id uuid REFERENCES public.fiscal_years(id) ON DELETE RESTRICT,
  bidang text NOT NULL DEFAULT 'Bidang Pelayanan Kesehatan',
  code text NOT NULL,
  name text NOT NULL,
  custodian_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  opening_balance numeric(18, 2) NOT NULL DEFAULT 0 CHECK (opening_balance >= 0),
  is_default boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT true,
  notes text NOT NULL DEFAULT '',
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (code, bidang)
);

-- Seed default kas tunai & rekening bank operasional bila belum ada
INSERT INTO public.cash_accounts (code, name, bidang, opening_balance, is_default, notes)
VALUES ('KAS-BPP-01', 'Kas Tunai Bendahara Pengeluaran Pembantu', 'Bidang Pelayanan Kesehatan', 0, true, 'Akun kas tunai utama BPP')
ON CONFLICT (code, bidang) DO NOTHING;

INSERT INTO public.bank_accounts (account_code, bank_name, account_number, account_holder, bidang, opening_balance, is_default, notes)
VALUES ('BANK-BPP-01', 'Bank Pembangunan Daerah (BPD)', '001-01-000123-4', 'BPP Bidang Pelayanan Kesehatan Dinkes', 'Bidang Pelayanan Kesehatan', 0, true, 'Rekening bank operasional UP/GU/TU BPP')
ON CONFLICT (account_number, bidang) DO NOTHING;

-- 4. TABEL PERIODE PEMBUKUAN & PENUTUPAN BUKU BULANAN
CREATE TABLE IF NOT EXISTS public.bookkeeping_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fiscal_year_id uuid NOT NULL REFERENCES public.fiscal_years(id) ON DELETE RESTRICT,
  bidang text NOT NULL DEFAULT 'Bidang Pelayanan Kesehatan',
  period_year integer NOT NULL CHECK (period_year >= 2020 AND period_year <= 2100),
  period_month integer NOT NULL CHECK (period_month >= 1 AND period_month <= 12),
  period_code text NOT NULL,
  period_label text NOT NULL,
  opening_bku_balance numeric(18, 2) NOT NULL DEFAULT 0,
  opening_bank_balance numeric(18, 2) NOT NULL DEFAULT 0,
  opening_cash_balance numeric(18, 2) NOT NULL DEFAULT 0,
  opening_tax_balance numeric(18, 2) NOT NULL DEFAULT 0,
  opening_advance_balance numeric(18, 2) NOT NULL DEFAULT 0,
  total_receipts numeric(18, 2) NOT NULL DEFAULT 0,
  total_expenses numeric(18, 2) NOT NULL DEFAULT 0,
  closing_bku_balance numeric(18, 2) NOT NULL DEFAULT 0,
  closing_bank_balance numeric(18, 2) NOT NULL DEFAULT 0,
  closing_cash_balance numeric(18, 2) NOT NULL DEFAULT 0,
  closing_tax_balance numeric(18, 2) NOT NULL DEFAULT 0,
  closing_advance_balance numeric(18, 2) NOT NULL DEFAULT 0,
  bank_statement_balance numeric(18, 2) NOT NULL DEFAULT 0,
  physical_cash_count numeric(18, 2) NOT NULL DEFAULT 0,
  reconciliation_notes text NOT NULL DEFAULT '',
  discrepancy_notes text NOT NULL DEFAULT '',
  status text NOT NULL CHECK (status IN ('TERBUKA', 'DRAFT_PENUTUPAN', 'DITUTUP', 'DIBUKA_KEMBALI')) DEFAULT 'TERBUKA',
  closed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  closed_at timestamptz,
  reopened_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reopened_at timestamptz,
  reopen_reason text NOT NULL DEFAULT '',
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (fiscal_year_id, bidang, period_year, period_month)
);

-- 5. TABEL BERITA ACARA PEMERIKSAAN KAS (REGISTER PENUTUPAN KAS)
CREATE TABLE IF NOT EXISTS public.cash_examinations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  period_id uuid NOT NULL REFERENCES public.bookkeeping_periods(id) ON DELETE CASCADE,
  fiscal_year_id uuid NOT NULL REFERENCES public.fiscal_years(id) ON DELETE RESTRICT,
  bidang text NOT NULL DEFAULT 'Bidang Pelayanan Kesehatan',
  examination_date date NOT NULL DEFAULT CURRENT_DATE,
  document_number text NOT NULL UNIQUE,
  system_cash_balance numeric(18, 2) NOT NULL DEFAULT 0,
  physical_cash_total numeric(18, 2) NOT NULL DEFAULT 0,
  system_bank_balance numeric(18, 2) NOT NULL DEFAULT 0,
  bank_statement_balance numeric(18, 2) NOT NULL DEFAULT 0,
  cash_difference numeric(18, 2) GENERATED ALWAYS AS (physical_cash_total - system_cash_balance) STORED,
  bank_difference numeric(18, 2) GENERATED ALWAYS AS (bank_statement_balance - system_bank_balance) STORED,
  denomination_breakdown jsonb NOT NULL DEFAULT '{}'::jsonb,
  discrepancy_explanation text NOT NULL DEFAULT '',
  bpp_name text NOT NULL DEFAULT '',
  bpp_nip text NOT NULL DEFAULT '',
  supervisor_name text NOT NULL DEFAULT '',
  supervisor_nip text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  status text NOT NULL CHECK (status IN ('DRAFT', 'FINAL')) DEFAULT 'DRAFT',
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 6. PERLUASAN TABEL LAMA FASE 2–4 (TANPA DUPLIKASI TABEL)
ALTER TABLE public.fund_receipts
  ADD COLUMN IF NOT EXISTS bank_account_id uuid REFERENCES public.bank_accounts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS bookkeeping_status text NOT NULL DEFAULT 'BELUM_DIBUKUKAN';

ALTER TABLE public.fund_receipts
  DROP CONSTRAINT IF EXISTS fund_receipts_bookkeeping_status_check;
ALTER TABLE public.fund_receipts
  ADD CONSTRAINT fund_receipts_bookkeeping_status_check CHECK (
    bookkeeping_status IN ('BELUM_DIBUKUKAN', 'SIAP_DIBUKUKAN', 'SUDAH_DIBUKUKAN', 'DIKOREKSI', 'DIBATALKAN')
  );

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS bookkeeping_status text NOT NULL DEFAULT 'BELUM_DIBUKUKAN',
  ADD COLUMN IF NOT EXISTS bookkeeping_posted_at timestamptz,
  ADD COLUMN IF NOT EXISTS bookkeeping_posted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE public.transactions
  DROP CONSTRAINT IF EXISTS transactions_bookkeeping_status_check;
ALTER TABLE public.transactions
  ADD CONSTRAINT transactions_bookkeeping_status_check CHECK (
    bookkeeping_status IN ('BELUM_DIBUKUKAN', 'SIAP_DIBUKUKAN', 'SUDAH_DIBUKUKAN', 'DIKOREKSI', 'DIBATALKAN')
  );

ALTER TABLE public.tax_records
  ADD COLUMN IF NOT EXISTS fiscal_year_id uuid REFERENCES public.fiscal_years(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS tax_rate_id uuid REFERENCES public.master_tax_rates(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS billing_code text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS due_date date,
  ADD COLUMN IF NOT EXISTS deposit_method text NOT NULL DEFAULT 'Transfer Bank',
  ADD COLUMN IF NOT EXISTS bank_account_id uuid REFERENCES public.bank_accounts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cash_account_id uuid REFERENCES public.cash_accounts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS deposit_document_id uuid REFERENCES public.documents(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS collection_bookkeeping_status text NOT NULL DEFAULT 'BELUM_DIBUKUKAN',
  ADD COLUMN IF NOT EXISTS deposit_bookkeeping_status text NOT NULL DEFAULT 'BELUM_DIBUKUKAN',
  ADD COLUMN IF NOT EXISTS notes text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS deposited_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

-- Sinkronkan fiscal_year_id pada tax_records lama
UPDATE public.tax_records tr
SET fiscal_year_id = t.fiscal_year_id
FROM public.transactions t
WHERE tr.transaction_id = t.id
  AND tr.fiscal_year_id IS NULL;

-- 7. TABEL PERGESERAN UANG BANK <-> KAS TUNAI
CREATE TABLE IF NOT EXISTS public.cash_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transfer_number text NOT NULL UNIQUE,
  fiscal_year_id uuid NOT NULL REFERENCES public.fiscal_years(id) ON DELETE RESTRICT,
  bidang text NOT NULL DEFAULT 'Bidang Pelayanan Kesehatan',
  transfer_date date NOT NULL DEFAULT CURRENT_DATE,
  direction text NOT NULL CHECK (direction IN ('BANK_TO_CASH', 'CASH_TO_BANK')) DEFAULT 'BANK_TO_CASH',
  bank_account_id uuid NOT NULL REFERENCES public.bank_accounts(id) ON DELETE RESTRICT,
  cash_account_id uuid NOT NULL REFERENCES public.cash_accounts(id) ON DELETE RESTRICT,
  funding_source_id uuid REFERENCES public.funding_sources(id) ON DELETE SET NULL,
  amount numeric(18, 2) NOT NULL CHECK (amount > 0),
  proof_number text NOT NULL DEFAULT '',
  description text NOT NULL,
  status text NOT NULL CHECK (status IN ('TERCATAT', 'BATAL')) DEFAULT 'TERCATAT',
  bookkeeping_status text NOT NULL CHECK (bookkeeping_status IN ('BELUM_DIBUKUKAN', 'SUDAH_DIBUKUKAN', 'DIKOREKSI', 'DIBATALKAN')) DEFAULT 'BELUM_DIBUKUKAN',
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 8. TABEL BUKU PEMBANTU PANJAR (HEADER & PERTANGGUNGJAWABAN)
CREATE TABLE IF NOT EXISTS public.advance_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  advance_number text NOT NULL UNIQUE,
  fiscal_year_id uuid NOT NULL REFERENCES public.fiscal_years(id) ON DELETE RESTRICT,
  funding_source_id uuid NOT NULL REFERENCES public.funding_sources(id) ON DELETE RESTRICT,
  sub_activity_id uuid NOT NULL REFERENCES public.sub_activities(id) ON DELETE RESTRICT,
  account_id uuid REFERENCES public.budget_accounts(id) ON DELETE RESTRICT,
  pptk_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  bidang text NOT NULL DEFAULT 'Bidang Pelayanan Kesehatan',
  given_date date NOT NULL DEFAULT CURRENT_DATE,
  proof_number text NOT NULL DEFAULT '',
  purpose text NOT NULL,
  payment_method text NOT NULL CHECK (payment_method IN ('Kas Tunai', 'Transfer Bank')) DEFAULT 'Transfer Bank',
  bank_account_id uuid REFERENCES public.bank_accounts(id) ON DELETE SET NULL,
  cash_account_id uuid REFERENCES public.cash_accounts(id) ON DELETE SET NULL,
  fund_receipt_id uuid REFERENCES public.fund_receipts(id) ON DELETE SET NULL,
  given_amount numeric(18, 2) NOT NULL CHECK (given_amount > 0),
  accounted_amount numeric(18, 2) NOT NULL DEFAULT 0 CHECK (accounted_amount >= 0),
  returned_amount numeric(18, 2) NOT NULL DEFAULT 0 CHECK (returned_amount >= 0),
  topup_amount numeric(18, 2) NOT NULL DEFAULT 0 CHECK (topup_amount >= 0),
  status text NOT NULL CHECK (
    status IN (
      'BELUM_DIPERTANGGUNGJAWABKAN',
      'DALAM_PROSES',
      'SEBAGIAN_DIPERTANGGUNGJAWABKAN',
      'SUDAH_DIPERTANGGUNGJAWABKAN',
      'ADA_SISA_DIKEMBALIKAN',
      'BATAL'
    )
  ) DEFAULT 'BELUM_DIPERTANGGUNGJAWABKAN',
  bookkeeping_status text NOT NULL CHECK (bookkeeping_status IN ('BELUM_DIBUKUKAN', 'SUDAH_DIBUKUKAN', 'DIKOREKSI', 'DIBATALKAN')) DEFAULT 'BELUM_DIBUKUKAN',
  notes text NOT NULL DEFAULT '',
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.advance_accountabilities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  advance_id uuid NOT NULL REFERENCES public.advance_records(id) ON DELETE CASCADE,
  entry_kind text NOT NULL CHECK (entry_kind IN ('PERTANGGUNGJAWABAN', 'PENGEMBALIAN_SISA', 'TAMBAHAN_PEMBAYARAN')),
  record_date date NOT NULL DEFAULT CURRENT_DATE,
  proof_number text NOT NULL DEFAULT '',
  sub_activity_id uuid NOT NULL REFERENCES public.sub_activities(id) ON DELETE RESTRICT,
  account_id uuid REFERENCES public.budget_accounts(id) ON DELETE RESTRICT,
  payment_method text CHECK (payment_method IN ('Kas Tunai', 'Transfer Bank')),
  bank_account_id uuid REFERENCES public.bank_accounts(id) ON DELETE SET NULL,
  cash_account_id uuid REFERENCES public.cash_accounts(id) ON DELETE SET NULL,
  amount numeric(18, 2) NOT NULL CHECK (amount > 0),
  description text NOT NULL,
  document_id uuid REFERENCES public.documents(id) ON DELETE SET NULL,
  verification_status text NOT NULL CHECK (verification_status IN ('MENUNGGU', 'DISETUJUI', 'DITOLAK')) DEFAULT 'MENUNGGU',
  verifier_note text NOT NULL DEFAULT '',
  verified_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  verified_at timestamptz,
  bookkeeping_posted boolean NOT NULL DEFAULT false,
  submitted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.documents
  ADD COLUMN IF NOT EXISTS advance_id uuid REFERENCES public.advance_records(id) ON DELETE SET NULL;

-- 9. TABEL HEADER BATCH POSTING PEMBUKUAN & KOREKSI (IDEMPOTENT)
CREATE TABLE IF NOT EXISTS public.bookkeeping_posting_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_number text NOT NULL UNIQUE,
  fiscal_year_id uuid NOT NULL REFERENCES public.fiscal_years(id) ON DELETE RESTRICT,
  period_id uuid REFERENCES public.bookkeeping_periods(id) ON DELETE RESTRICT,
  bidang text NOT NULL DEFAULT 'Bidang Pelayanan Kesehatan',
  source_type text NOT NULL CHECK (
    source_type IN (
      'FUND_RECEIPT',
      'TRANSACTION',
      'TU_REFUND',
      'CASH_SHIFT',
      'TAX_COLLECTION',
      'TAX_DEPOSIT',
      'ADVANCE_GIVEN',
      'ADVANCE_ACCOUNTABILITY',
      'ADVANCE_REFUND',
      'ADVANCE_TOPUP',
      'CORRECTION_REVERSAL'
    )
  ),
  source_id uuid,
  idempotency_key text NOT NULL UNIQUE,
  event_type text NOT NULL,
  posting_date date NOT NULL,
  description text NOT NULL,
  total_receipt numeric(18, 2) NOT NULL DEFAULT 0,
  total_expense numeric(18, 2) NOT NULL DEFAULT 0,
  bookkeeping_status text NOT NULL CHECK (bookkeeping_status IN ('SUDAH_DIBUKUKAN', 'DIKOREKSI', 'DIBATALKAN')) DEFAULT 'SUDAH_DIBUKUKAN',
  reversed_batch_id uuid REFERENCES public.bookkeeping_posting_batches(id) ON DELETE SET NULL,
  correction_reason text NOT NULL DEFAULT '',
  posted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  posted_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 10. TABEL BARIS PEMBUKUAN (BKU & SELURUH BUKU PEMBANTU)
CREATE TABLE IF NOT EXISTS public.bookkeeping_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL REFERENCES public.bookkeeping_posting_batches(id) ON DELETE RESTRICT,
  sequence_no integer NOT NULL CHECK (sequence_no > 0),
  entry_code text NOT NULL UNIQUE,
  fiscal_year_id uuid NOT NULL REFERENCES public.fiscal_years(id) ON DELETE RESTRICT,
  period_id uuid REFERENCES public.bookkeeping_periods(id) ON DELETE RESTRICT,
  bidang text NOT NULL DEFAULT 'Bidang Pelayanan Kesehatan',
  book_type text NOT NULL CHECK (
    book_type IN ('BKU', 'BANK', 'KAS_TUNAI', 'PAJAK', 'PANJAR', 'SUB_RINCIAN_OBJEK')
  ),
  event_type text NOT NULL,
  source_type text NOT NULL,
  source_id uuid,
  source_number text NOT NULL DEFAULT '',
  entry_date date NOT NULL,
  proof_number text NOT NULL DEFAULT '',
  description text NOT NULL,
  transaction_kind text NOT NULL,
  mechanism text NOT NULL CHECK (mechanism IN ('UP', 'GU', 'UP/GU', 'TU', 'LS', 'NON_MEKANISME')) DEFAULT 'NON_MEKANISME',
  payment_method text NOT NULL DEFAULT '',
  funding_source_id uuid REFERENCES public.funding_sources(id) ON DELETE RESTRICT,
  sub_activity_id uuid REFERENCES public.sub_activities(id) ON DELETE RESTRICT,
  account_id uuid REFERENCES public.budget_accounts(id) ON DELETE RESTRICT,
  bank_account_id uuid REFERENCES public.bank_accounts(id) ON DELETE RESTRICT,
  cash_account_id uuid REFERENCES public.cash_accounts(id) ON DELETE RESTRICT,
  tax_record_id uuid REFERENCES public.tax_records(id) ON DELETE RESTRICT,
  advance_id uuid REFERENCES public.advance_records(id) ON DELETE RESTRICT,
  receipt_amount numeric(18, 2) NOT NULL DEFAULT 0 CHECK (receipt_amount >= 0),
  expense_amount numeric(18, 2) NOT NULL DEFAULT 0 CHECK (expense_amount >= 0),
  running_balance numeric(18, 2) NOT NULL DEFAULT 0,
  is_ls_non_cash boolean NOT NULL DEFAULT false,
  is_cash_shift boolean NOT NULL DEFAULT false,
  bookkeeping_status text NOT NULL CHECK (bookkeeping_status IN ('SUDAH_DIBUKUKAN', 'DIKOREKSI', 'DIBATALKAN')) DEFAULT 'SUDAH_DIBUKUKAN',
  reversal_of_entry_id uuid REFERENCES public.bookkeeping_entries(id) ON DELETE SET NULL,
  correction_reason text NOT NULL DEFAULT '',
  posted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  posted_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (fiscal_year_id, bidang, book_type, sequence_no)
);

-- 11. INDEKS PERFORMA FASE 5
CREATE INDEX IF NOT EXISTS idx_bk_periods_fy ON public.bookkeeping_periods(fiscal_year_id, period_year, period_month);
CREATE INDEX IF NOT EXISTS idx_bk_batches_source ON public.bookkeeping_posting_batches(source_type, source_id);
CREATE INDEX IF NOT EXISTS idx_bk_entries_book_date ON public.bookkeeping_entries(fiscal_year_id, book_type, entry_date, sequence_no);
CREATE INDEX IF NOT EXISTS idx_bk_entries_source ON public.bookkeeping_entries(source_type, source_id);
CREATE INDEX IF NOT EXISTS idx_bk_entries_period ON public.bookkeeping_entries(period_id);
CREATE INDEX IF NOT EXISTS idx_cash_transfers_fy ON public.cash_transfers(fiscal_year_id, transfer_date);
CREATE INDEX IF NOT EXISTS idx_advance_records_fy ON public.advance_records(fiscal_year_id, pptk_id);
CREATE INDEX IF NOT EXISTS idx_advance_acct_adv ON public.advance_accountabilities(advance_id);

-- TRIGGER UPDATED_AT
DROP TRIGGER IF EXISTS trg_bank_accounts_updated_at ON public.bank_accounts;
CREATE TRIGGER trg_bank_accounts_updated_at BEFORE UPDATE ON public.bank_accounts
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_cash_accounts_updated_at ON public.cash_accounts;
CREATE TRIGGER trg_cash_accounts_updated_at BEFORE UPDATE ON public.cash_accounts
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_bookkeeping_periods_updated_at ON public.bookkeeping_periods;
CREATE TRIGGER trg_bookkeeping_periods_updated_at BEFORE UPDATE ON public.bookkeeping_periods
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_cash_examinations_updated_at ON public.cash_examinations;
CREATE TRIGGER trg_cash_examinations_updated_at BEFORE UPDATE ON public.cash_examinations
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_cash_transfers_updated_at ON public.cash_transfers;
CREATE TRIGGER trg_cash_transfers_updated_at BEFORE UPDATE ON public.cash_transfers
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_advance_records_updated_at ON public.advance_records;
CREATE TRIGGER trg_advance_records_updated_at BEFORE UPDATE ON public.advance_records
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_advance_accountabilities_updated_at ON public.advance_accountabilities;
CREATE TRIGGER trg_advance_accountabilities_updated_at BEFORE UPDATE ON public.advance_accountabilities
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_bk_batches_updated_at ON public.bookkeeping_posting_batches;
CREATE TRIGGER trg_bk_batches_updated_at BEFORE UPDATE ON public.bookkeeping_posting_batches
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- 12. PROTEKSI PENGUNCIAN PERIODE & IMMUTABILITY PEMBUKUAN
CREATE OR REPLACE FUNCTION public.guard_bookkeeping_immutability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Baris pembukuan BPP tidak boleh dihapus secara langsung; gunakan mekanisme koreksi/pembalikan resmi.';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.receipt_amount IS DISTINCT FROM OLD.receipt_amount
       OR NEW.expense_amount IS DISTINCT FROM OLD.expense_amount
       OR NEW.entry_date IS DISTINCT FROM OLD.entry_date
       OR NEW.book_type IS DISTINCT FROM OLD.book_type THEN
      RAISE EXCEPTION 'Nominal, tanggal, dan jenis buku pada baris pembukuan tidak dapat diubah langsung; gunakan mekanisme koreksi/pembalikan.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_bk_entries_immutability ON public.bookkeeping_entries;
CREATE TRIGGER trg_guard_bk_entries_immutability
BEFORE UPDATE OR DELETE ON public.bookkeeping_entries
FOR EACH ROW EXECUTE FUNCTION public.guard_bookkeeping_immutability();

CREATE OR REPLACE FUNCTION public.guard_closed_period_direct_edit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.status = 'DITUTUP'
     AND current_setting('smartbpp.allow_period_reopen', true) IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'Periode pembukuan % sudah DITUTUP dan terkunci. Gunakan prosedur buka-kembali resmi dengan otorisasi BPP dan alasan audit.', OLD.period_label;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_closed_period ON public.bookkeeping_periods;
CREATE TRIGGER trg_guard_closed_period
BEFORE UPDATE ON public.bookkeeping_periods
FOR EACH ROW EXECUTE FUNCTION public.guard_closed_period_direct_edit();

-- 13. FUNGSI INTERNAL HELPER: AMBIL/BUAT PERIODE & HITUNG SALDO BERJALAN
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

-- Hitung ulang saldo berjalan kronologis untuk suatu buku pada TA & Bidang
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
      -- Saldo panjar = diberikan + topup - pertanggungjawaban - pengembalian
      v_running := v_running + rec.expense_amount - rec.receipt_amount;
    ELSE
      -- SUB_RINCIAN_OBJEK = akumulasi belanja bruto
      v_running := v_running + rec.expense_amount - rec.receipt_amount;
    END IF;

    UPDATE public.bookkeeping_entries
    SET running_balance = v_running
    WHERE id = rec.id;
  END LOOP;
END;
$$;

-- Helper sisip 1 baris entry pembukuan dengan nomor urut konsisten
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

-- ============================================================================
-- 14. ATOMIC RPC MESIN PEMBUKUAN FASE 5
-- ============================================================================

-- 14A. Posting Penerimaan Dana SP2D (UP / GU / TU)
CREATE OR REPLACE FUNCTION public.post_fund_receipt_to_bookkeeping(
  target_receipt_id uuid,
  target_bank_account_id uuid DEFAULT NULL
)
RETURNS public.bookkeeping_posting_batches
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rec public.fund_receipts%ROWTYPE;
  v_period public.bookkeeping_periods%ROWTYPE;
  v_batch public.bookkeeping_posting_batches%ROWTYPE;
  v_bidang text;
  v_bank_id uuid;
  v_idem text;
  v_batch_no text;
  v_actor_email text;
  v_actor_role text;
BEGIN
  IF NOT public.is_bpp() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya BPP yang berwenang melakukan pembukuan.';
  END IF;

  v_bidang := public.current_user_bidang();
  SELECT email, role INTO v_actor_email, v_actor_role FROM public.profiles WHERE id = auth.uid();

  SELECT * INTO v_rec FROM public.fund_receipts WHERE id = target_receipt_id FOR UPDATE;
  IF NOT FOUND OR v_rec.status <> 'TERCATAT' THEN
    RAISE EXCEPTION 'Dokumen penerimaan dana SP2D tidak ditemukan atau sudah dibatalkan.';
  END IF;

  v_idem := 'POST:FUND_RECEIPT:' || v_rec.id::text;
  IF EXISTS (
    SELECT 1 FROM public.bookkeeping_posting_batches
    WHERE idempotency_key = v_idem AND bookkeeping_status = 'SUDAH_DIBUKUKAN'
  ) THEN
    RAISE EXCEPTION 'Penerimaan SP2D % sudah pernah dibukukan (pencegahan pembukuan ganda).', v_rec.sp2d_number;
  END IF;

  v_bank_id := COALESCE(
    target_bank_account_id,
    v_rec.bank_account_id,
    (SELECT id FROM public.bank_accounts WHERE bidang = v_bidang AND is_active = true ORDER BY is_default DESC, created_at ASC LIMIT 1)
  );
  IF v_bank_id IS NULL THEN
    RAISE EXCEPTION 'Master rekening bank BPP aktif belum tersedia.';
  END IF;

  v_period := public.ensure_open_bookkeeping_period(v_rec.fiscal_year_id, v_rec.receipt_date, v_bidang);

  v_batch_no := format('BCH-SP2D-%s-%s', to_char(v_rec.receipt_date, 'YYYYMMDD'), upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5)));

  INSERT INTO public.bookkeeping_posting_batches (
    batch_number, fiscal_year_id, period_id, bidang, source_type, source_id, idempotency_key,
    event_type, posting_date, description, total_receipt, total_expense, posted_by
  )
  VALUES (
    v_batch_no, v_rec.fiscal_year_id, v_period.id, v_bidang, 'FUND_RECEIPT', v_rec.id, v_idem,
    'PENERIMAAN_SP2D', v_rec.receipt_date,
    format('Penerimaan %s SP2D %s — %s', v_rec.mechanism, v_rec.sp2d_number, v_rec.description),
    v_rec.amount, 0, auth.uid()
  )
  RETURNING * INTO v_batch;

  -- A1: BKU sisi penerimaan
  PERFORM public.insert_bookkeeping_row(
    v_batch.id, v_rec.fiscal_year_id, v_period.id, v_bidang, 'BKU', 'PENERIMAAN_SP2D',
    'FUND_RECEIPT', v_rec.id, v_rec.sp2d_number, v_rec.receipt_date, v_rec.sp2d_number,
    format('Penerimaan Dana %s SP2D %s (%s)', v_rec.mechanism, v_rec.sp2d_number, v_rec.description),
    'Penerimaan SP2D ' || v_rec.mechanism, v_rec.mechanism, 'Transfer Bank',
    v_rec.funding_source_id, NULL, NULL, v_bank_id, NULL, NULL, NULL,
    v_rec.amount, 0, false, false
  );

  -- A2: Buku Pembantu Bank sisi penerimaan
  PERFORM public.insert_bookkeeping_row(
    v_batch.id, v_rec.fiscal_year_id, v_period.id, v_bidang, 'BANK', 'PENERIMAAN_SP2D',
    'FUND_RECEIPT', v_rec.id, v_rec.sp2d_number, v_rec.receipt_date, v_rec.sp2d_number,
    format('Penerimaan SP2D %s %s ke Rekening Bank', v_rec.mechanism, v_rec.sp2d_number),
    'Penerimaan SP2D ' || v_rec.mechanism, v_rec.mechanism, 'Transfer Bank',
    v_rec.funding_source_id, NULL, NULL, v_bank_id, NULL, NULL, NULL,
    v_rec.amount, 0, false, false
  );

  UPDATE public.fund_receipts
  SET bookkeeping_status = 'SUDAH_DIBUKUKAN',
      bank_account_id = v_bank_id
  WHERE id = v_rec.id;

  INSERT INTO public.audit_logs (actor_id, actor_email, actor_role, module, action, entity_type, entity_id, summary, after_data)
  VALUES (
    auth.uid(), v_actor_email, v_actor_role, 'Pembukuan BPP', 'POST_FUND_RECEIPT', 'bookkeeping_posting_batches', v_batch.id::text,
    format('Membukukan penerimaan SP2D %s (%s) sebesar %s ke BKU & Buku Bank', v_rec.sp2d_number, v_rec.mechanism, v_rec.amount),
    jsonb_build_object('batch_number', v_batch.batch_number, 'amount', v_rec.amount, 'mechanism', v_rec.mechanism)
  );

  RETURN v_batch;
END;
$$;

-- 14B. Posting Transaksi Belanja yang Sudah Dibayar (UP/GU, TU, dan LS)
CREATE OR REPLACE FUNCTION public.post_transaction_to_bookkeeping(
  target_tx_id uuid,
  target_bank_account_id uuid DEFAULT NULL,
  target_cash_account_id uuid DEFAULT NULL
)
RETURNS public.bookkeeping_posting_batches
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tx public.transactions%ROWTYPE;
  v_pay public.transaction_payments%ROWTYPE;
  v_tax public.tax_records%ROWTYPE;
  v_period public.bookkeeping_periods%ROWTYPE;
  v_batch public.bookkeeping_posting_batches%ROWTYPE;
  v_bidang text;
  v_bank_id uuid;
  v_cash_id uuid;
  v_post_date date;
  v_proof text;
  v_idem text;
  v_batch_no text;
  v_actor_email text;
  v_actor_role text;
  v_bank_balance numeric(18,2);
  v_cash_balance numeric(18,2);
BEGIN
  IF NOT public.is_bpp() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya BPP yang berwenang melakukan pembukuan.';
  END IF;

  v_bidang := public.current_user_bidang();
  SELECT email, role INTO v_actor_email, v_actor_role FROM public.profiles WHERE id = auth.uid();

  SELECT * INTO v_tx FROM public.transactions WHERE id = target_tx_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transaksi tidak ditemukan.';
  END IF;

  IF v_tx.status = 'DIBATALKAN' THEN
    RAISE EXCEPTION 'Transaksi yang dibatalkan tidak dapat dibukukan.';
  END IF;

  IF COALESCE(v_tx.payment_status, 'BELUM_DIBAYAR') <> 'DIBAYAR' THEN
    RAISE EXCEPTION 'Transaksi % belum dibayar. Hanya transaksi yang sudah dibayar yang dapat dibukukan.', v_tx.tx_number;
  END IF;

  v_idem := 'POST:TRANSACTION:' || v_tx.id::text;
  IF EXISTS (
    SELECT 1 FROM public.bookkeeping_posting_batches
    WHERE idempotency_key = v_idem AND bookkeeping_status = 'SUDAH_DIBUKUKAN'
  ) THEN
    RAISE EXCEPTION 'Transaksi % sudah dibukukan sebelumnya (pencegahan pembukuan ganda).', v_tx.tx_number;
  END IF;

  SELECT * INTO v_pay
  FROM public.transaction_payments
  WHERE transaction_id = v_tx.id AND status = 'TERCATAT' AND payment_type = 'PEMBAYARAN_BELANJA'
  ORDER BY created_at DESC LIMIT 1;

  v_post_date := COALESCE(v_pay.payment_date, v_tx.tx_date);
  v_proof := COALESCE(NULLIF(v_pay.reference_number, ''), NULLIF(v_tx.transfer_reference, ''), NULLIF(v_tx.invoice_number, ''), v_pay.payment_number, v_tx.tx_number);

  v_period := public.ensure_open_bookkeeping_period(v_tx.fiscal_year_id, v_post_date, v_bidang);

  v_batch_no := format('BCH-TRX-%s-%s', to_char(v_post_date, 'YYYYMMDD'), upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5)));

  IF v_tx.mechanism = 'LS' THEN
    -- ATURAN F: PEMBAYARAN LS (Pencatatan Berpasangan di BKU, SRO Kolom LS, TANPA mengubah saldo aktual Bank/Kas Tunai BPP)
    INSERT INTO public.bookkeeping_posting_batches (
      batch_number, fiscal_year_id, period_id, bidang, source_type, source_id, idempotency_key,
      event_type, posting_date, description, total_receipt, total_expense, posted_by
    )
    VALUES (
      v_batch_no, v_tx.fiscal_year_id, v_period.id, v_bidang, 'TRANSACTION', v_tx.id, v_idem,
      'BELANJA_LS', v_post_date,
      format('[LS - Non Kas BPP] %s — %s', v_tx.tx_number, v_tx.description),
      v_tx.gross_amount, v_tx.gross_amount, auth.uid()
    )
    RETURNING * INTO v_batch;

    -- BKU sisi penerimaan (LS Non-Kas BPP)
    PERFORM public.insert_bookkeeping_row(
      v_batch.id, v_tx.fiscal_year_id, v_period.id, v_bidang, 'BKU', 'BELANJA_LS_PENERIMAAN',
      'TRANSACTION', v_tx.id, v_tx.tx_number, v_post_date, v_proof,
      format('[LS - Non Kas BPP] Penerimaan SP2D LS BUD (%s)', v_tx.description),
      'Penerimaan LS BUD', 'LS', 'LS BUD',
      v_tx.funding_source_id, v_tx.sub_activity_id, v_tx.account_id, NULL, NULL, NULL, NULL,
      v_tx.gross_amount, 0, true, false
    );

    -- BKU sisi pengeluaran (LS Non-Kas BPP) pada tanggal yang sama
    PERFORM public.insert_bookkeeping_row(
      v_batch.id, v_tx.fiscal_year_id, v_period.id, v_bidang, 'BKU', 'BELANJA_LS_PENGELUARAN',
      'TRANSACTION', v_tx.id, v_tx.tx_number, v_post_date, v_proof,
      format('[LS - Non Kas BPP] Pembayaran Langsung Pihak Ketiga: %s (%s)', v_tx.recipient_name, v_tx.description),
      'Belanja LS', 'LS', 'LS BUD',
      v_tx.funding_source_id, v_tx.sub_activity_id, v_tx.account_id, NULL, NULL, NULL, NULL,
      0, v_tx.gross_amount, true, false
    );

    -- Buku Pembantu Sub Rincian Objek Belanja (Kolom LS = Bruto)
    PERFORM public.insert_bookkeeping_row(
      v_batch.id, v_tx.fiscal_year_id, v_period.id, v_bidang, 'SUB_RINCIAN_OBJEK', 'BELANJA_LS_PENGELUARAN',
      'TRANSACTION', v_tx.id, v_tx.tx_number, v_post_date, v_proof,
      format('%s — %s (%s)', v_tx.tx_number, v_tx.description, v_tx.recipient_name),
      'Realisasi Belanja LS', 'LS', 'LS BUD',
      v_tx.funding_source_id, v_tx.sub_activity_id, v_tx.account_id, NULL, NULL, NULL, NULL,
      0, v_tx.gross_amount, true, false
    );

  ELSE
    -- ATURAN C (+ G jika terdapat potongan/pungutan pajak): BELANJA UP/GU atau TU
    IF v_tx.payment_method = 'Kas Tunai' THEN
      v_cash_id := COALESCE(
        target_cash_account_id,
        (SELECT id FROM public.cash_accounts WHERE bidang = v_bidang AND is_active = true ORDER BY is_default DESC, created_at ASC LIMIT 1)
      );
      IF v_cash_id IS NULL THEN
        RAISE EXCEPTION 'Master akun Kas Tunai BPP belum tersedia.';
      END IF;
      SELECT COALESCE((SELECT opening_balance FROM public.cash_accounts WHERE id = v_cash_id), 0) + COALESCE(SUM(receipt_amount - expense_amount), 0)
      INTO v_cash_balance
      FROM public.bookkeeping_entries
      WHERE fiscal_year_id = v_tx.fiscal_year_id AND bidang = v_bidang AND book_type = 'KAS_TUNAI' AND cash_account_id = v_cash_id;

      IF v_cash_balance < v_tx.net_amount THEN
        RAISE EXCEPTION 'Saldo Buku Pembantu Kas Tunai (%) tidak mencukupi untuk pengeluaran netto %.', v_cash_balance, v_tx.net_amount;
      END IF;
    ELSE
      v_bank_id := COALESCE(
        target_bank_account_id,
        (SELECT id FROM public.bank_accounts WHERE bidang = v_bidang AND is_active = true ORDER BY is_default DESC, created_at ASC LIMIT 1)
      );
      IF v_bank_id IS NULL THEN
        RAISE EXCEPTION 'Master rekening Bank BPP belum tersedia.';
      END IF;
      SELECT COALESCE((SELECT opening_balance FROM public.bank_accounts WHERE id = v_bank_id), 0) + COALESCE(SUM(receipt_amount - expense_amount), 0)
      INTO v_bank_balance
      FROM public.bookkeeping_entries
      WHERE fiscal_year_id = v_tx.fiscal_year_id AND bidang = v_bidang AND book_type = 'BANK' AND bank_account_id = v_bank_id;

      IF v_bank_balance < v_tx.net_amount THEN
        RAISE EXCEPTION 'Saldo Buku Pembantu Bank (%) tidak mencukupi untuk pengeluaran netto %.', v_bank_balance, v_tx.net_amount;
      END IF;
    END IF;

    INSERT INTO public.bookkeeping_posting_batches (
      batch_number, fiscal_year_id, period_id, bidang, source_type, source_id, idempotency_key,
      event_type, posting_date, description, total_receipt, total_expense, posted_by
    )
    VALUES (
      v_batch_no, v_tx.fiscal_year_id, v_period.id, v_bidang, 'TRANSACTION', v_tx.id, v_idem,
      'BELANJA_UP_GU_TU', v_post_date,
      format('Belanja %s (%s) — %s', v_tx.mechanism, v_tx.tx_number, v_tx.description),
      v_tx.tax_amount, v_tx.gross_amount, auth.uid()
    )
    RETURNING * INTO v_batch;

    -- C1: BKU sisi pengeluaran sebesar nilai bruto belanja
    PERFORM public.insert_bookkeeping_row(
      v_batch.id, v_tx.fiscal_year_id, v_period.id, v_bidang, 'BKU', 'BELANJA_UP_GU_TU',
      'TRANSACTION', v_tx.id, v_tx.tx_number, v_post_date, v_proof,
      format('Belanja %s %s — %s (%s)', v_tx.mechanism, v_tx.expense_type, v_tx.description, v_tx.recipient_name),
      'Belanja ' || v_tx.mechanism, v_tx.mechanism, v_tx.payment_method,
      v_tx.funding_source_id, v_tx.sub_activity_id, v_tx.account_id, v_bank_id, v_cash_id, NULL, NULL,
      0, v_tx.gross_amount, false, false
    );

    -- C2: Buku Pembantu Bank atau Kas Tunai sisi pengeluaran sebesar netto dibayarkan
    PERFORM public.insert_bookkeeping_row(
      v_batch.id, v_tx.fiscal_year_id, v_period.id, v_bidang,
      CASE WHEN v_tx.payment_method = 'Kas Tunai' THEN 'KAS_TUNAI' ELSE 'BANK' END,
      'BELANJA_UP_GU_TU',
      'TRANSACTION', v_tx.id, v_tx.tx_number, v_post_date, v_proof,
      format('Pembayaran %s %s kepada %s (%s)', v_tx.payment_method, v_tx.tx_number, v_tx.recipient_name, v_tx.description),
      'Pembayaran Belanja', v_tx.mechanism, v_tx.payment_method,
      v_tx.funding_source_id, v_tx.sub_activity_id, v_tx.account_id, v_bank_id, v_cash_id, NULL, NULL,
      0, v_tx.net_amount, false, false
    );

    -- C3: Buku Pembantu Sub Rincian Objek Belanja sebesar nilai bruto
    PERFORM public.insert_bookkeeping_row(
      v_batch.id, v_tx.fiscal_year_id, v_period.id, v_bidang, 'SUB_RINCIAN_OBJEK', 'BELANJA_UP_GU_TU',
      'TRANSACTION', v_tx.id, v_tx.tx_number, v_post_date, v_proof,
      format('%s — %s (%s)', v_tx.tx_number, v_tx.description, v_tx.recipient_name),
      'Realisasi Belanja ' || v_tx.mechanism, v_tx.mechanism, v_tx.payment_method,
      v_tx.funding_source_id, v_tx.sub_activity_id, v_tx.account_id, v_bank_id, v_cash_id, NULL, NULL,
      0, v_tx.gross_amount, false, false
    );

    -- G: Jika terdapat pemotongan/pemungutan pajak, catat di tax_records, BKU (penerimaan), dan Buku Pembantu Pajak (penerimaan)
    IF COALESCE(v_tx.tax_amount, 0) > 0 THEN
      SELECT * INTO v_tax FROM public.tax_records WHERE transaction_id = v_tx.id LIMIT 1 FOR UPDATE;
      IF NOT FOUND THEN
        INSERT INTO public.tax_records (
          transaction_id, fiscal_year_id, tax_type, tax_base, tax_rate, tax_amount,
          withholding_number, collected_at, status, collection_bookkeeping_status, created_by
        )
        VALUES (
          v_tx.id, v_tx.fiscal_year_id, COALESCE(NULLIF(v_tx.tax_type, ''), 'Pajak Belanja'),
          COALESCE(NULLIF(v_tx.tax_base, 0), v_tx.gross_amount), COALESCE(v_tx.tax_rate, 0), v_tx.tax_amount,
          'BPP-' || v_tx.tx_number, v_post_date, 'BELUM_DISETOR', 'SUDAH_DIBUKUKAN', auth.uid()
        )
        RETURNING * INTO v_tax;
      ELSE
        UPDATE public.tax_records
        SET fiscal_year_id = COALESCE(fiscal_year_id, v_tx.fiscal_year_id),
            collected_at = COALESCE(collected_at, v_post_date),
            collection_bookkeeping_status = 'SUDAH_DIBUKUKAN'
        WHERE id = v_tax.id;
      END IF;

      -- G1: BKU sisi penerimaan pajak dipungut/dipotong
      PERFORM public.insert_bookkeeping_row(
        v_batch.id, v_tx.fiscal_year_id, v_period.id, v_bidang, 'BKU', 'PEMUNGUTAN_PAJAK',
        'TAX_COLLECTION', v_tax.id, v_tx.tx_number, v_post_date, COALESCE(NULLIF(v_tax.withholding_number, ''), v_proof),
        format('Pungut/Potong %s atas %s (%s)', v_tax.tax_type, v_tx.tx_number, v_tx.description),
        'Pemungutan Pajak', v_tx.mechanism, v_tx.payment_method,
        v_tx.funding_source_id, v_tx.sub_activity_id, v_tx.account_id, v_bank_id, v_cash_id, v_tax.id, NULL,
        v_tx.tax_amount, 0, false, false
      );

      -- G2: Buku Pembantu Pajak sisi penerimaan
      PERFORM public.insert_bookkeeping_row(
        v_batch.id, v_tx.fiscal_year_id, v_period.id, v_bidang, 'PAJAK', 'PEMUNGUTAN_PAJAK',
        'TAX_COLLECTION', v_tax.id, v_tx.tx_number, v_post_date, COALESCE(NULLIF(v_tax.withholding_number, ''), v_proof),
        format('Pemungutan/Pemotongan %s — %s', v_tax.tax_type, v_tx.description),
        'Pemungutan Pajak', v_tx.mechanism, v_tx.payment_method,
        v_tx.funding_source_id, v_tx.sub_activity_id, v_tx.account_id, v_bank_id, v_cash_id, v_tax.id, NULL,
        v_tx.tax_amount, 0, false, false
      );
    END IF;
  END IF;

  UPDATE public.transactions
  SET status = 'DIBUKUKAN',
      bookkeeping_status = 'SUDAH_DIBUKUKAN',
      bookkeeping_posted_at = now(),
      bookkeeping_posted_by = auth.uid(),
      is_locked_for_bookkeeping = true
  WHERE id = v_tx.id;

  INSERT INTO public.audit_logs (actor_id, actor_email, actor_role, module, action, entity_type, entity_id, summary, after_data)
  VALUES (
    auth.uid(), v_actor_email, v_actor_role, 'Pembukuan BPP', 'POST_TRANSACTION', 'bookkeeping_posting_batches', v_batch.id::text,
    format('Membukukan transaksi %s (%s) bruto %s ke pembukuan BPP', v_tx.tx_number, v_tx.mechanism, v_tx.gross_amount),
    jsonb_build_object('batch_number', v_batch.batch_number, 'tx_number', v_tx.tx_number, 'gross_amount', v_tx.gross_amount, 'mechanism', v_tx.mechanism)
  );

  RETURN v_batch;
END;
$$;

-- 14C. Pergeseran Uang Bank <-> Kas Tunai (Otomatis catat BKU, Bank, Kas Tunai)
CREATE OR REPLACE FUNCTION public.record_and_post_cash_shift(
  p_fiscal_year_id uuid,
  p_transfer_date date,
  p_direction text,
  p_bank_account_id uuid,
  p_cash_account_id uuid,
  p_funding_source_id uuid,
  p_amount numeric,
  p_proof_number text,
  p_description text
)
RETURNS public.cash_transfers
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_bidang text;
  v_period public.bookkeeping_periods%ROWTYPE;
  v_transfer public.cash_transfers%ROWTYPE;
  v_batch public.bookkeeping_posting_batches%ROWTYPE;
  v_bank_bal numeric(18,2);
  v_cash_bal numeric(18,2);
  v_no text;
  v_batch_no text;
  v_actor_email text;
  v_actor_role text;
BEGIN
  IF NOT public.is_bpp() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya BPP yang berwenang mencatat pergeseran uang.';
  END IF;
  IF COALESCE(p_amount, 0) <= 0 THEN
    RAISE EXCEPTION 'Nominal pergeseran uang harus lebih dari 0.';
  END IF;
  IF p_direction NOT IN ('BANK_TO_CASH', 'CASH_TO_BANK') THEN
    RAISE EXCEPTION 'Arah pergeseran tidak valid.';
  END IF;

  v_bidang := public.current_user_bidang();
  SELECT email, role INTO v_actor_email, v_actor_role FROM public.profiles WHERE id = auth.uid();

  v_period := public.ensure_open_bookkeeping_period(p_fiscal_year_id, p_transfer_date, v_bidang);

  IF p_direction = 'BANK_TO_CASH' THEN
    SELECT COALESCE((SELECT opening_balance FROM public.bank_accounts WHERE id = p_bank_account_id), 0) + COALESCE(SUM(receipt_amount - expense_amount), 0)
    INTO v_bank_bal
    FROM public.bookkeeping_entries
    WHERE fiscal_year_id = p_fiscal_year_id AND bidang = v_bidang AND book_type = 'BANK' AND bank_account_id = p_bank_account_id;

    IF v_bank_bal < p_amount THEN
      RAISE EXCEPTION 'Saldo Buku Pembantu Bank (%) tidak mencukupi untuk penarikan tunai %.', v_bank_bal, p_amount;
    END IF;
  ELSE
    SELECT COALESCE((SELECT opening_balance FROM public.cash_accounts WHERE id = p_cash_account_id), 0) + COALESCE(SUM(receipt_amount - expense_amount), 0)
    INTO v_cash_bal
    FROM public.bookkeeping_entries
    WHERE fiscal_year_id = p_fiscal_year_id AND bidang = v_bidang AND book_type = 'KAS_TUNAI' AND cash_account_id = p_cash_account_id;

    IF v_cash_bal < p_amount THEN
      RAISE EXCEPTION 'Saldo Buku Pembantu Kas Tunai (%) tidak mencukupi untuk setoran ke bank %.', v_cash_bal, p_amount;
    END IF;
  END IF;

  v_no := format('PGS-%s-%s', to_char(p_transfer_date, 'YYYYMMDD'), upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5)));

  INSERT INTO public.cash_transfers (
    transfer_number, fiscal_year_id, bidang, transfer_date, direction, bank_account_id, cash_account_id,
    funding_source_id, amount, proof_number, description, status, bookkeeping_status, created_by
  )
  VALUES (
    v_no, p_fiscal_year_id, v_bidang, p_transfer_date, p_direction, p_bank_account_id, p_cash_account_id,
    p_funding_source_id, p_amount, trim(COALESCE(p_proof_number, '')), trim(p_description), 'TERCATAT', 'SUDAH_DIBUKUKAN', auth.uid()
  )
  RETURNING * INTO v_transfer;

  v_batch_no := format('BCH-PGS-%s-%s', to_char(p_transfer_date, 'YYYYMMDD'), upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5)));

  INSERT INTO public.bookkeeping_posting_batches (
    batch_number, fiscal_year_id, period_id, bidang, source_type, source_id, idempotency_key,
    event_type, posting_date, description, total_receipt, total_expense, posted_by
  )
  VALUES (
    v_batch_no, p_fiscal_year_id, v_period.id, v_bidang, 'CASH_SHIFT', v_transfer.id, 'POST:CASH_SHIFT:' || v_transfer.id::text,
    CASE WHEN p_direction = 'BANK_TO_CASH' THEN 'PERGESERAN_BANK_KE_KAS' ELSE 'PERGESERAN_KAS_KE_BANK' END,
    p_transfer_date, trim(p_description), p_amount, p_amount, auth.uid()
  )
  RETURNING * INTO v_batch;

  -- BKU: Pengeluaran dan Penerimaan berpasangan (bukan belanja)
  PERFORM public.insert_bookkeeping_row(
    v_batch.id, p_fiscal_year_id, v_period.id, v_bidang, 'BKU',
    CASE WHEN p_direction = 'BANK_TO_CASH' THEN 'PERGESERAN_BANK_KE_KAS' ELSE 'PERGESERAN_KAS_KE_BANK' END,
    'CASH_SHIFT', v_transfer.id, v_no, p_transfer_date, COALESCE(NULLIF(trim(p_proof_number), ''), v_no),
    format('[Pergeseran Uang] %s (Sisi Keluar)', trim(p_description)),
    'Pergeseran Uang (Keluar)', 'NON_MEKANISME', CASE WHEN p_direction = 'BANK_TO_CASH' THEN 'Transfer Bank' ELSE 'Kas Tunai' END,
    p_funding_source_id, NULL, NULL, p_bank_account_id, p_cash_account_id, NULL, NULL,
    0, p_amount, false, true
  );

  PERFORM public.insert_bookkeeping_row(
    v_batch.id, p_fiscal_year_id, v_period.id, v_bidang, 'BKU',
    CASE WHEN p_direction = 'BANK_TO_CASH' THEN 'PERGESERAN_BANK_KE_KAS' ELSE 'PERGESERAN_KAS_KE_BANK' END,
    'CASH_SHIFT', v_transfer.id, v_no, p_transfer_date, COALESCE(NULLIF(trim(p_proof_number), ''), v_no),
    format('[Pergeseran Uang] %s (Sisi Masuk)', trim(p_description)),
    'Pergeseran Uang (Masuk)', 'NON_MEKANISME', CASE WHEN p_direction = 'BANK_TO_CASH' THEN 'Kas Tunai' ELSE 'Transfer Bank' END,
    p_funding_source_id, NULL, NULL, p_bank_account_id, p_cash_account_id, NULL, NULL,
    p_amount, 0, false, true
  );

  IF p_direction = 'BANK_TO_CASH' THEN
    PERFORM public.insert_bookkeeping_row(
      v_batch.id, p_fiscal_year_id, v_period.id, v_bidang, 'BANK', 'PERGESERAN_BANK_KE_KAS',
      'CASH_SHIFT', v_transfer.id, v_no, p_transfer_date, COALESCE(NULLIF(trim(p_proof_number), ''), v_no),
      format('Penarikan Tunai ke Kas Tunai BPP — %s', trim(p_description)),
      'Pergeseran ke Kas Tunai', 'NON_MEKANISME', 'Transfer Bank',
      p_funding_source_id, NULL, NULL, p_bank_account_id, p_cash_account_id, NULL, NULL,
      0, p_amount, false, true
    );
    PERFORM public.insert_bookkeeping_row(
      v_batch.id, p_fiscal_year_id, v_period.id, v_bidang, 'KAS_TUNAI', 'PERGESERAN_BANK_KE_KAS',
      'CASH_SHIFT', v_transfer.id, v_no, p_transfer_date, COALESCE(NULLIF(trim(p_proof_number), ''), v_no),
      format('Penerimaan Uang Tunai dari Rekening Bank — %s', trim(p_description)),
      'Penerimaan dari Bank', 'NON_MEKANISME', 'Kas Tunai',
      p_funding_source_id, NULL, NULL, p_bank_account_id, p_cash_account_id, NULL, NULL,
      p_amount, 0, false, true
    );
  ELSE
    PERFORM public.insert_bookkeeping_row(
      v_batch.id, p_fiscal_year_id, v_period.id, v_bidang, 'KAS_TUNAI', 'PERGESERAN_KAS_KE_BANK',
      'CASH_SHIFT', v_transfer.id, v_no, p_transfer_date, COALESCE(NULLIF(trim(p_proof_number), ''), v_no),
      format('Penyetoran Uang Tunai ke Rekening Bank — %s', trim(p_description)),
      'Setor ke Bank', 'NON_MEKANISME', 'Kas Tunai',
      p_funding_source_id, NULL, NULL, p_bank_account_id, p_cash_account_id, NULL, NULL,
      0, p_amount, false, true
    );
    PERFORM public.insert_bookkeeping_row(
      v_batch.id, p_fiscal_year_id, v_period.id, v_bidang, 'BANK', 'PERGESERAN_KAS_KE_BANK',
      'CASH_SHIFT', v_transfer.id, v_no, p_transfer_date, COALESCE(NULLIF(trim(p_proof_number), ''), v_no),
      format('Penerimaan Setoran Kas Tunai ke Bank — %s', trim(p_description)),
      'Terima dari Kas Tunai', 'NON_MEKANISME', 'Transfer Bank',
      p_funding_source_id, NULL, NULL, p_bank_account_id, p_cash_account_id, NULL, NULL,
      p_amount, 0, false, true
    );
  END IF;

  INSERT INTO public.audit_logs (actor_id, actor_email, actor_role, module, action, entity_type, entity_id, summary, after_data)
  VALUES (
    auth.uid(), v_actor_email, v_actor_role, 'Pembukuan BPP', 'CASH_SHIFT', 'cash_transfers', v_transfer.id::text,
    format('Mencatat pergeseran uang %s (%s) sebesar %s', v_no, p_direction, p_amount),
    jsonb_build_object('transfer_number', v_no, 'direction', p_direction, 'amount', p_amount)
  );

  RETURN v_transfer;
END;
$$;

-- 14D. Penyetoran Pajak ke Kas Negara (Otomatis BKU Pengeluaran, Buku Pajak Pengeluaran, Bank/Kas Tunai Pengeluaran)
CREATE OR REPLACE FUNCTION public.record_and_post_tax_deposit(
  target_tax_id uuid,
  p_deposited_at date,
  p_ntpn text,
  p_billing_code text DEFAULT '',
  p_deposit_method text DEFAULT 'Transfer Bank',
  p_bank_account_id uuid DEFAULT NULL,
  p_cash_account_id uuid DEFAULT NULL,
  p_notes text DEFAULT ''
)
RETURNS public.tax_records
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tax public.tax_records%ROWTYPE;
  v_tx public.transactions%ROWTYPE;
  v_period public.bookkeeping_periods%ROWTYPE;
  v_batch public.bookkeeping_posting_batches%ROWTYPE;
  v_bidang text;
  v_bank_id uuid;
  v_cash_id uuid;
  v_idem text;
  v_batch_no text;
  v_actor_email text;
  v_actor_role text;
BEGIN
  IF NOT public.is_bpp() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya BPP yang berwenang mencatat penyetoran pajak.';
  END IF;
  IF length(trim(COALESCE(p_ntpn, ''))) = 0 THEN
    RAISE EXCEPTION 'Nomor NTPN / referensi bukti setor wajib diisi.';
  END IF;

  v_bidang := public.current_user_bidang();
  SELECT email, role INTO v_actor_email, v_actor_role FROM public.profiles WHERE id = auth.uid();

  SELECT * INTO v_tax FROM public.tax_records WHERE id = target_tax_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Data pajak tidak ditemukan.';
  END IF;

  SELECT * INTO v_tx FROM public.transactions WHERE id = v_tax.transaction_id;

  v_idem := 'POST:TAX_DEPOSIT:' || v_tax.id::text;
  IF EXISTS (
    SELECT 1 FROM public.bookkeeping_posting_batches
    WHERE idempotency_key = v_idem AND bookkeeping_status = 'SUDAH_DIBUKUKAN'
  ) THEN
    RAISE EXCEPTION 'Penyetoran pajak % sudah dibukukan sebelumnya.', v_tax.tax_type;
  END IF;

  -- Jika pemungutan pajak belum dibukukan ke BKU & Buku Pajak, pastikan tercatat dahulu
  IF v_tax.collection_bookkeeping_status <> 'SUDAH_DIBUKUKAN' THEN
    v_period := public.ensure_open_bookkeeping_period(v_tx.fiscal_year_id, COALESCE(v_tax.collected_at, v_tx.tx_date), v_bidang);
    v_batch_no := format('BCH-PJK-PGT-%s-%s', to_char(COALESCE(v_tax.collected_at, v_tx.tx_date), 'YYYYMMDD'), upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 4)));
    INSERT INTO public.bookkeeping_posting_batches (
      batch_number, fiscal_year_id, period_id, bidang, source_type, source_id, idempotency_key,
      event_type, posting_date, description, total_receipt, total_expense, posted_by
    )
    VALUES (
      v_batch_no, v_tx.fiscal_year_id, v_period.id, v_bidang, 'TAX_COLLECTION', v_tax.id, 'POST:TAX_COLLECTION:' || v_tax.id::text,
      'PEMUNGUTAN_PAJAK', COALESCE(v_tax.collected_at, v_tx.tx_date),
      format('Pemungutan %s atas %s', v_tax.tax_type, v_tx.tx_number), v_tax.tax_amount, 0, auth.uid()
    )
    RETURNING * INTO v_batch;

    PERFORM public.insert_bookkeeping_row(
      v_batch.id, v_tx.fiscal_year_id, v_period.id, v_bidang, 'BKU', 'PEMUNGUTAN_PAJAK',
      'TAX_COLLECTION', v_tax.id, v_tx.tx_number, COALESCE(v_tax.collected_at, v_tx.tx_date),
      COALESCE(NULLIF(v_tax.withholding_number, ''), v_tx.tx_number),
      format('Pungut/Potong %s (%s)', v_tax.tax_type, v_tx.description),
      'Pemungutan Pajak', v_tx.mechanism, v_tx.payment_method,
      v_tx.funding_source_id, v_tx.sub_activity_id, v_tx.account_id, NULL, NULL, v_tax.id, NULL,
      v_tax.tax_amount, 0, false, false
    );
    PERFORM public.insert_bookkeeping_row(
      v_batch.id, v_tx.fiscal_year_id, v_period.id, v_bidang, 'PAJAK', 'PEMUNGUTAN_PAJAK',
      'TAX_COLLECTION', v_tax.id, v_tx.tx_number, COALESCE(v_tax.collected_at, v_tx.tx_date),
      COALESCE(NULLIF(v_tax.withholding_number, ''), v_tx.tx_number),
      format('Pemungutan %s (%s)', v_tax.tax_type, v_tx.description),
      'Pemungutan Pajak', v_tx.mechanism, v_tx.payment_method,
      v_tx.funding_source_id, v_tx.sub_activity_id, v_tx.account_id, NULL, NULL, v_tax.id, NULL,
      v_tax.tax_amount, 0, false, false
    );
  END IF;

  IF p_deposit_method = 'Kas Tunai' THEN
    v_cash_id := COALESCE(p_cash_account_id, (SELECT id FROM public.cash_accounts WHERE bidang = v_bidang AND is_active = true ORDER BY is_default DESC LIMIT 1));
  ELSE
    v_bank_id := COALESCE(p_bank_account_id, (SELECT id FROM public.bank_accounts WHERE bidang = v_bidang AND is_active = true ORDER BY is_default DESC LIMIT 1));
  END IF;

  v_period := public.ensure_open_bookkeeping_period(v_tx.fiscal_year_id, p_deposited_at, v_bidang);
  v_batch_no := format('BCH-PJK-STR-%s-%s', to_char(p_deposited_at, 'YYYYMMDD'), upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 4)));

  INSERT INTO public.bookkeeping_posting_batches (
    batch_number, fiscal_year_id, period_id, bidang, source_type, source_id, idempotency_key,
    event_type, posting_date, description, total_receipt, total_expense, posted_by
  )
  VALUES (
    v_batch_no, v_tx.fiscal_year_id, v_period.id, v_bidang, 'TAX_DEPOSIT', v_tax.id, v_idem,
    'PENYETORAN_PAJAK', p_deposited_at,
    format('Setor %s NTPN %s (%s)', v_tax.tax_type, trim(p_ntpn), v_tx.tx_number),
    0, v_tax.tax_amount, auth.uid()
  )
  RETURNING * INTO v_batch;

  -- H1: BKU sisi pengeluaran
  PERFORM public.insert_bookkeeping_row(
    v_batch.id, v_tx.fiscal_year_id, v_period.id, v_bidang, 'BKU', 'PENYETORAN_PAJAK',
    'TAX_DEPOSIT', v_tax.id, v_tx.tx_number, p_deposited_at, trim(p_ntpn),
    format('Penyetoran %s (NTPN: %s) atas %s', v_tax.tax_type, trim(p_ntpn), v_tx.tx_number),
    'Penyetoran Pajak', v_tx.mechanism, p_deposit_method,
    v_tx.funding_source_id, v_tx.sub_activity_id, v_tx.account_id, v_bank_id, v_cash_id, v_tax.id, NULL,
    0, v_tax.tax_amount, false, false
  );

  -- H2: Buku Pembantu Pajak sisi pengeluaran
  PERFORM public.insert_bookkeeping_row(
    v_batch.id, v_tx.fiscal_year_id, v_period.id, v_bidang, 'PAJAK', 'PENYETORAN_PAJAK',
    'TAX_DEPOSIT', v_tax.id, v_tx.tx_number, p_deposited_at, trim(p_ntpn),
    format('Setor ke Kas Negara %s (NTPN: %s)', v_tax.tax_type, trim(p_ntpn)),
    'Penyetoran Pajak', v_tx.mechanism, p_deposit_method,
    v_tx.funding_source_id, v_tx.sub_activity_id, v_tx.account_id, v_bank_id, v_cash_id, v_tax.id, NULL,
    0, v_tax.tax_amount, false, false
  );

  -- H3: Buku Pembantu Bank atau Kas Tunai sisi pengeluaran
  PERFORM public.insert_bookkeeping_row(
    v_batch.id, v_tx.fiscal_year_id, v_period.id, v_bidang,
    CASE WHEN p_deposit_method = 'Kas Tunai' THEN 'KAS_TUNAI' ELSE 'BANK' END,
    'PENYETORAN_PAJAK',
    'TAX_DEPOSIT', v_tax.id, v_tx.tx_number, p_deposited_at, trim(p_ntpn),
    format('Pembayaran Setoran Pajak %s (NTPN: %s)', v_tax.tax_type, trim(p_ntpn)),
    'Penyetoran Pajak', v_tx.mechanism, p_deposit_method,
    v_tx.funding_source_id, v_tx.sub_activity_id, v_tx.account_id, v_bank_id, v_cash_id, v_tax.id, NULL,
    0, v_tax.tax_amount, false, false
  );

  UPDATE public.tax_records
  SET status = 'DISETOR',
      deposited_at = p_deposited_at,
      ntpn = trim(p_ntpn),
      billing_code = trim(COALESCE(p_billing_code, billing_code)),
      deposit_method = p_deposit_method,
      bank_account_id = v_bank_id,
      cash_account_id = v_cash_id,
      collection_bookkeeping_status = 'SUDAH_DIBUKUKAN',
      deposit_bookkeeping_status = 'SUDAH_DIBUKUKAN',
      notes = trim(COALESCE(p_notes, notes)),
      deposited_by = auth.uid()
  WHERE id = v_tax.id
  RETURNING * INTO v_tax;

  INSERT INTO public.audit_logs (actor_id, actor_email, actor_role, module, action, entity_type, entity_id, summary, after_data)
  VALUES (
    auth.uid(), v_actor_email, v_actor_role, 'Buku Pembantu Pajak', 'DEPOSIT_TAX', 'tax_records', v_tax.id::text,
    format('Menyetor dan membukukan pajak %s sebesar %s dengan NTPN %s', v_tax.tax_type, v_tax.tax_amount, trim(p_ntpn)),
    jsonb_build_object('ntpn', trim(p_ntpn), 'tax_amount', v_tax.tax_amount, 'deposited_at', p_deposited_at)
  );

  RETURN v_tax;
END;
$$;

-- 14E. Pemberian Panjar & Posting Otomatis (BKU, Bank/Kas Tunai, Buku Pembantu Panjar)
CREATE OR REPLACE FUNCTION public.give_and_post_advance(
  p_fiscal_year_id uuid,
  p_funding_source_id uuid,
  p_sub_activity_id uuid,
  p_account_id uuid,
  p_pptk_id uuid,
  p_given_date date,
  p_proof_number text,
  p_purpose text,
  p_payment_method text,
  p_bank_account_id uuid,
  p_cash_account_id uuid,
  p_amount numeric,
  p_notes text DEFAULT ''
)
RETURNS public.advance_records
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_bidang text;
  v_period public.bookkeeping_periods%ROWTYPE;
  v_adv public.advance_records%ROWTYPE;
  v_batch public.bookkeeping_posting_batches%ROWTYPE;
  v_adv_no text;
  v_batch_no text;
  v_bank_id uuid;
  v_cash_id uuid;
  v_bal numeric(18,2);
  v_pptk_name text;
  v_actor_email text;
  v_actor_role text;
BEGIN
  IF NOT public.is_bpp() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya BPP yang berwenang memberikan dan membukukan panjar.';
  END IF;
  IF COALESCE(p_amount, 0) <= 0 THEN
    RAISE EXCEPTION 'Nominal panjar harus lebih dari 0.';
  END IF;

  v_bidang := public.current_user_bidang();
  SELECT email, role INTO v_actor_email, v_actor_role FROM public.profiles WHERE id = auth.uid();
  SELECT full_name INTO v_pptk_name FROM public.profiles WHERE id = p_pptk_id;

  v_period := public.ensure_open_bookkeeping_period(p_fiscal_year_id, p_given_date, v_bidang);

  IF p_payment_method = 'Kas Tunai' THEN
    v_cash_id := COALESCE(p_cash_account_id, (SELECT id FROM public.cash_accounts WHERE bidang = v_bidang AND is_active = true ORDER BY is_default DESC LIMIT 1));
    SELECT COALESCE((SELECT opening_balance FROM public.cash_accounts WHERE id = v_cash_id), 0) + COALESCE(SUM(receipt_amount - expense_amount), 0)
    INTO v_bal FROM public.bookkeeping_entries WHERE fiscal_year_id = p_fiscal_year_id AND bidang = v_bidang AND book_type = 'KAS_TUNAI' AND cash_account_id = v_cash_id;
    IF v_bal < p_amount THEN
      RAISE EXCEPTION 'Saldo Kas Tunai (%) tidak mencukupi untuk pemberian panjar %.', v_bal, p_amount;
    END IF;
  ELSE
    v_bank_id := COALESCE(p_bank_account_id, (SELECT id FROM public.bank_accounts WHERE bidang = v_bidang AND is_active = true ORDER BY is_default DESC LIMIT 1));
    SELECT COALESCE((SELECT opening_balance FROM public.bank_accounts WHERE id = v_bank_id), 0) + COALESCE(SUM(receipt_amount - expense_amount), 0)
    INTO v_bal FROM public.bookkeeping_entries WHERE fiscal_year_id = p_fiscal_year_id AND bidang = v_bidang AND book_type = 'BANK' AND bank_account_id = v_bank_id;
    IF v_bal < p_amount THEN
      RAISE EXCEPTION 'Saldo Rekening Bank (%) tidak mencukupi untuk pemberian panjar %.', v_bal, p_amount;
    END IF;
  END IF;

  v_adv_no := format('PJR-%s-%s', to_char(p_given_date, 'YYYYMMDD'), upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5)));

  INSERT INTO public.advance_records (
    advance_number, fiscal_year_id, funding_source_id, sub_activity_id, account_id, pptk_id,
    bidang, given_date, proof_number, purpose, payment_method, bank_account_id, cash_account_id,
    given_amount, status, bookkeeping_status, notes, created_by
  )
  VALUES (
    v_adv_no, p_fiscal_year_id, p_funding_source_id, p_sub_activity_id, p_account_id, p_pptk_id,
    v_bidang, p_given_date, COALESCE(NULLIF(trim(p_proof_number), ''), v_adv_no), trim(p_purpose),
    p_payment_method, v_bank_id, v_cash_id, p_amount, 'BELUM_DIPERTANGGUNGJAWABKAN', 'SUDAH_DIBUKUKAN',
    trim(COALESCE(p_notes, '')), auth.uid()
  )
  RETURNING * INTO v_adv;

  v_batch_no := format('BCH-PJR-%s-%s', to_char(p_given_date, 'YYYYMMDD'), upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5)));

  INSERT INTO public.bookkeeping_posting_batches (
    batch_number, fiscal_year_id, period_id, bidang, source_type, source_id, idempotency_key,
    event_type, posting_date, description, total_receipt, total_expense, posted_by
  )
  VALUES (
    v_batch_no, p_fiscal_year_id, v_period.id, v_bidang, 'ADVANCE_GIVEN', v_adv.id, 'POST:ADVANCE_GIVEN:' || v_adv.id::text,
    'PEMBERIAN_PANJAR', p_given_date,
    format('Pemberian Panjar %s kepada %s — %s', v_adv_no, COALESCE(v_pptk_name, 'PPTK'), trim(p_purpose)),
    0, p_amount, auth.uid()
  )
  RETURNING * INTO v_batch;

  -- D1: BKU pengeluaran
  PERFORM public.insert_bookkeeping_row(
    v_batch.id, p_fiscal_year_id, v_period.id, v_bidang, 'BKU', 'PEMBERIAN_PANJAR',
    'ADVANCE_GIVEN', v_adv.id, v_adv_no, p_given_date, v_adv.proof_number,
    format('Pemberian Panjar %s kepada %s (%s)', v_adv_no, COALESCE(v_pptk_name, 'PPTK'), trim(p_purpose)),
    'Pemberian Panjar', 'UP/GU', p_payment_method,
    p_funding_source_id, p_sub_activity_id, p_account_id, v_bank_id, v_cash_id, NULL, v_adv.id,
    0, p_amount, false, false
  );

  -- D2: Bank atau Kas Tunai pengeluaran
  PERFORM public.insert_bookkeeping_row(
    v_batch.id, p_fiscal_year_id, v_period.id, v_bidang,
    CASE WHEN p_payment_method = 'Kas Tunai' THEN 'KAS_TUNAI' ELSE 'BANK' END,
    'PEMBERIAN_PANJAR',
    'ADVANCE_GIVEN', v_adv.id, v_adv_no, p_given_date, v_adv.proof_number,
    format('Pencairan Panjar %s ke %s (%s)', v_adv_no, COALESCE(v_pptk_name, 'PPTK'), trim(p_purpose)),
    'Pemberian Panjar', 'UP/GU', p_payment_method,
    p_funding_source_id, p_sub_activity_id, p_account_id, v_bank_id, v_cash_id, NULL, v_adv.id,
    0, p_amount, false, false
  );

  -- D3: Buku Pembantu Panjar
  PERFORM public.insert_bookkeeping_row(
    v_batch.id, p_fiscal_year_id, v_period.id, v_bidang, 'PANJAR', 'PEMBERIAN_PANJAR',
    'ADVANCE_GIVEN', v_adv.id, v_adv_no, p_given_date, v_adv.proof_number,
    format('Panjar Kerja %s — %s', COALESCE(v_pptk_name, 'PPTK'), trim(p_purpose)),
    'Pemberian Panjar', 'UP/GU', p_payment_method,
    p_funding_source_id, p_sub_activity_id, p_account_id, v_bank_id, v_cash_id, NULL, v_adv.id,
    0, p_amount, false, false
  );

  INSERT INTO public.audit_logs (actor_id, actor_email, actor_role, module, action, entity_type, entity_id, summary, after_data)
  VALUES (
    auth.uid(), v_actor_email, v_actor_role, 'Buku Pembantu Panjar', 'GIVE_ADVANCE', 'advance_records', v_adv.id::text,
    format('Memberikan dan membukukan panjar %s kepada %s sebesar %s', v_adv_no, COALESCE(v_pptk_name, 'PPTK'), p_amount),
    jsonb_build_object('advance_number', v_adv_no, 'given_amount', p_amount, 'payment_method', p_payment_method)
  );

  RETURN v_adv;
END;
$$;

-- 14F. Verifikasi & Pembukuan Pertanggungjawaban / Pengembalian Sisa / Tambahan Panjar oleh BPP
CREATE OR REPLACE FUNCTION public.verify_and_post_advance_settlement(
  target_acct_id uuid,
  next_verification_status text,
  note_text text DEFAULT ''
)
RETURNS public.advance_accountabilities
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_acct public.advance_accountabilities%ROWTYPE;
  v_adv public.advance_records%ROWTYPE;
  v_period public.bookkeeping_periods%ROWTYPE;
  v_batch public.bookkeeping_posting_batches%ROWTYPE;
  v_bidang text;
  v_batch_no text;
  v_new_accounted numeric(18,2);
  v_new_returned numeric(18,2);
  v_new_topup numeric(18,2);
  v_new_adv_status text;
  v_remaining numeric(18,2);
  v_actor_email text;
  v_actor_role text;
BEGIN
  IF NOT public.is_bpp() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya BPP yang berwenang memverifikasi dan membukukan penyelesaian panjar.';
  END IF;
  IF next_verification_status NOT IN ('DISETUJUI', 'DITOLAK') THEN
    RAISE EXCEPTION 'Status verifikasi panjar harus DISETUJUI atau DITOLAK.';
  END IF;

  v_bidang := public.current_user_bidang();
  SELECT email, role INTO v_actor_email, v_actor_role FROM public.profiles WHERE id = auth.uid();

  SELECT * INTO v_acct FROM public.advance_accountabilities WHERE id = target_acct_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Data pertanggungjawaban/penyelesaian panjar tidak ditemukan.';
  END IF;
  IF v_acct.bookkeeping_posted THEN
    RAISE EXCEPTION 'Penyelesaian panjar ini sudah dibukukan.';
  END IF;

  SELECT * INTO v_adv FROM public.advance_records WHERE id = v_acct.advance_id FOR UPDATE;

  IF next_verification_status = 'DITOLAK' THEN
    UPDATE public.advance_accountabilities
    SET verification_status = 'DITOLAK',
        verifier_note = trim(COALESCE(note_text, '')),
        verified_by = auth.uid(),
        verified_at = now()
    WHERE id = v_acct.id
    RETURNING * INTO v_acct;
    RETURN v_acct;
  END IF;

  v_period := public.ensure_open_bookkeeping_period(v_adv.fiscal_year_id, v_acct.record_date, v_bidang);
  v_batch_no := format('BCH-PJS-%s-%s', to_char(v_acct.record_date, 'YYYYMMDD'), upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5)));

  INSERT INTO public.bookkeeping_posting_batches (
    batch_number, fiscal_year_id, period_id, bidang, source_type, source_id, idempotency_key,
    event_type, posting_date, description, total_receipt, total_expense, posted_by
  )
  VALUES (
    v_batch_no, v_adv.fiscal_year_id, v_period.id, v_bidang,
    CASE v_acct.entry_kind
      WHEN 'PERTANGGUNGJAWABAN' THEN 'ADVANCE_ACCOUNTABILITY'
      WHEN 'PENGEMBALIAN_SISA' THEN 'ADVANCE_REFUND'
      ELSE 'ADVANCE_TOPUP'
    END,
    v_acct.id,
    'POST:ADV_ACCT:' || v_acct.id::text,
    v_acct.entry_kind,
    v_acct.record_date,
    format('%s Panjar %s — %s', v_acct.entry_kind, v_adv.advance_number, v_acct.description),
    CASE WHEN v_acct.entry_kind = 'PENGEMBALIAN_SISA' THEN v_acct.amount ELSE 0 END,
    CASE WHEN v_acct.entry_kind IN ('PERTANGGUNGJAWABAN', 'TAMBAHAN_PEMBAYARAN') THEN v_acct.amount ELSE 0 END,
    auth.uid()
  )
  RETURNING * INTO v_batch;

  IF v_acct.entry_kind = 'PERTANGGUNGJAWABAN' THEN
    -- Catat pengesahan di Buku Pembantu Panjar (mengurangi saldo panjar) dan Realisasi Belanja di SRO
    PERFORM public.insert_bookkeeping_row(
      v_batch.id, v_adv.fiscal_year_id, v_period.id, v_bidang, 'PANJAR', 'PERTANGGUNGJAWABAN_PANJAR',
      'ADVANCE_ACCOUNTABILITY', v_acct.id, v_adv.advance_number, v_acct.record_date, v_acct.proof_number,
      format('Pertanggungjawaban Panjar %s — %s', v_adv.advance_number, v_acct.description),
      'Pertanggungjawaban Panjar', 'UP/GU', v_adv.payment_method,
      v_adv.funding_source_id, v_acct.sub_activity_id, COALESCE(v_acct.account_id, v_adv.account_id), NULL, NULL, NULL, v_adv.id,
      v_acct.amount, 0, false, false
    );
    PERFORM public.insert_bookkeeping_row(
      v_batch.id, v_adv.fiscal_year_id, v_period.id, v_bidang, 'SUB_RINCIAN_OBJEK', 'PERTANGGUNGJAWABAN_PANJAR',
      'ADVANCE_ACCOUNTABILITY', v_acct.id, v_adv.advance_number, v_acct.record_date, v_acct.proof_number,
      format('SPJ Panjar %s — %s', v_adv.advance_number, v_acct.description),
      'Belanja Pertanggungjawaban Panjar', 'UP/GU', v_adv.payment_method,
      v_adv.funding_source_id, v_acct.sub_activity_id, COALESCE(v_acct.account_id, v_adv.account_id), NULL, NULL, NULL, v_adv.id,
      0, v_acct.amount, false, false
    );
  ELSIF v_acct.entry_kind = 'PENGEMBALIAN_SISA' THEN
    v_acct.bank_account_id := CASE WHEN COALESCE(v_acct.payment_method, v_adv.payment_method) = 'Transfer Bank'
      THEN COALESCE(v_acct.bank_account_id, v_adv.bank_account_id, (SELECT id FROM public.bank_accounts WHERE bidang = v_bidang AND is_active = true ORDER BY is_default DESC LIMIT 1))
      ELSE NULL END;
    v_acct.cash_account_id := CASE WHEN COALESCE(v_acct.payment_method, v_adv.payment_method) = 'Kas Tunai'
      THEN COALESCE(v_acct.cash_account_id, v_adv.cash_account_id, (SELECT id FROM public.cash_accounts WHERE bidang = v_bidang AND is_active = true ORDER BY is_default DESC LIMIT 1))
      ELSE NULL END;

    PERFORM public.insert_bookkeeping_row(
      v_batch.id, v_adv.fiscal_year_id, v_period.id, v_bidang, 'BKU', 'PENGEMBALIAN_PANJAR',
      'ADVANCE_REFUND', v_acct.id, v_adv.advance_number, v_acct.record_date, v_acct.proof_number,
      format('Pengembalian Sisa Panjar %s — %s', v_adv.advance_number, v_acct.description),
      'Pengembalian Sisa Panjar', 'UP/GU', COALESCE(v_acct.payment_method, v_adv.payment_method),
      v_adv.funding_source_id, v_adv.sub_activity_id, v_adv.account_id, v_acct.bank_account_id, v_acct.cash_account_id, NULL, v_adv.id,
      v_acct.amount, 0, false, false
    );
    PERFORM public.insert_bookkeeping_row(
      v_batch.id, v_adv.fiscal_year_id, v_period.id, v_bidang,
      CASE WHEN COALESCE(v_acct.payment_method, v_adv.payment_method) = 'Kas Tunai' THEN 'KAS_TUNAI' ELSE 'BANK' END,
      'PENGEMBALIAN_PANJAR',
      'ADVANCE_REFUND', v_acct.id, v_adv.advance_number, v_acct.record_date, v_acct.proof_number,
      format('Setoran Pengembalian Sisa Panjar %s', v_adv.advance_number),
      'Pengembalian Sisa Panjar', 'UP/GU', COALESCE(v_acct.payment_method, v_adv.payment_method),
      v_adv.funding_source_id, v_adv.sub_activity_id, v_adv.account_id, v_acct.bank_account_id, v_acct.cash_account_id, NULL, v_adv.id,
      v_acct.amount, 0, false, false
    );
    PERFORM public.insert_bookkeeping_row(
      v_batch.id, v_adv.fiscal_year_id, v_period.id, v_bidang, 'PANJAR', 'PENGEMBALIAN_PANJAR',
      'ADVANCE_REFUND', v_acct.id, v_adv.advance_number, v_acct.record_date, v_acct.proof_number,
      format('Pengembalian Kelebihan Panjar %s', v_adv.advance_number),
      'Pengembalian Sisa Panjar', 'UP/GU', COALESCE(v_acct.payment_method, v_adv.payment_method),
      v_adv.funding_source_id, v_adv.sub_activity_id, v_adv.account_id, v_acct.bank_account_id, v_acct.cash_account_id, NULL, v_adv.id,
      v_acct.amount, 0, false, false
    );
  ELSE
    -- TAMBAHAN_PEMBAYARAN (Kekurangan Panjar)
    v_acct.bank_account_id := CASE WHEN COALESCE(v_acct.payment_method, v_adv.payment_method) = 'Transfer Bank'
      THEN COALESCE(v_acct.bank_account_id, v_adv.bank_account_id, (SELECT id FROM public.bank_accounts WHERE bidang = v_bidang AND is_active = true ORDER BY is_default DESC LIMIT 1))
      ELSE NULL END;
    v_acct.cash_account_id := CASE WHEN COALESCE(v_acct.payment_method, v_adv.payment_method) = 'Kas Tunai'
      THEN COALESCE(v_acct.cash_account_id, v_adv.cash_account_id, (SELECT id FROM public.cash_accounts WHERE bidang = v_bidang AND is_active = true ORDER BY is_default DESC LIMIT 1))
      ELSE NULL END;

    PERFORM public.insert_bookkeeping_row(
      v_batch.id, v_adv.fiscal_year_id, v_period.id, v_bidang, 'BKU', 'TAMBAHAN_PANJAR',
      'ADVANCE_TOPUP', v_acct.id, v_adv.advance_number, v_acct.record_date, v_acct.proof_number,
      format('Pembayaran Kekurangan Panjar %s — %s', v_adv.advance_number, v_acct.description),
      'Tambahan Pembayaran Panjar', 'UP/GU', COALESCE(v_acct.payment_method, v_adv.payment_method),
      v_adv.funding_source_id, v_adv.sub_activity_id, COALESCE(v_acct.account_id, v_adv.account_id), v_acct.bank_account_id, v_acct.cash_account_id, NULL, v_adv.id,
      0, v_acct.amount, false, false
    );
    PERFORM public.insert_bookkeeping_row(
      v_batch.id, v_adv.fiscal_year_id, v_period.id, v_bidang,
      CASE WHEN COALESCE(v_acct.payment_method, v_adv.payment_method) = 'Kas Tunai' THEN 'KAS_TUNAI' ELSE 'BANK' END,
      'TAMBAHAN_PANJAR',
      'ADVANCE_TOPUP', v_acct.id, v_adv.advance_number, v_acct.record_date, v_acct.proof_number,
      format('Bayar Tambahan Kekurangan Panjar %s', v_adv.advance_number),
      'Tambahan Pembayaran Panjar', 'UP/GU', COALESCE(v_acct.payment_method, v_adv.payment_method),
      v_adv.funding_source_id, v_adv.sub_activity_id, COALESCE(v_acct.account_id, v_adv.account_id), v_acct.bank_account_id, v_acct.cash_account_id, NULL, v_adv.id,
      0, v_acct.amount, false, false
    );
    PERFORM public.insert_bookkeeping_row(
      v_batch.id, v_adv.fiscal_year_id, v_period.id, v_bidang, 'PANJAR', 'TAMBAHAN_PANJAR',
      'ADVANCE_TOPUP', v_acct.id, v_adv.advance_number, v_acct.record_date, v_acct.proof_number,
      format('Tambahan Pembayaran Panjar %s', v_adv.advance_number),
      'Tambahan Pembayaran Panjar', 'UP/GU', COALESCE(v_acct.payment_method, v_adv.payment_method),
      v_adv.funding_source_id, v_adv.sub_activity_id, COALESCE(v_acct.account_id, v_adv.account_id), v_acct.bank_account_id, v_acct.cash_account_id, NULL, v_adv.id,
      0, v_acct.amount, false, false
    );
  END IF;

  UPDATE public.advance_accountabilities
  SET verification_status = 'DISETUJUI',
      verifier_note = trim(COALESCE(note_text, '')),
      verified_by = auth.uid(),
      verified_at = now(),
      bookkeeping_posted = true
  WHERE id = v_acct.id
  RETURNING * INTO v_acct;

  v_new_accounted := v_adv.accounted_amount + CASE WHEN v_acct.entry_kind = 'PERTANGGUNGJAWABAN' THEN v_acct.amount ELSE 0 END;
  v_new_returned := v_adv.returned_amount + CASE WHEN v_acct.entry_kind = 'PENGEMBALIAN_SISA' THEN v_acct.amount ELSE 0 END;
  v_new_topup := v_adv.topup_amount + CASE WHEN v_acct.entry_kind = 'TAMBAHAN_PEMBAYARAN' THEN v_acct.amount ELSE 0 END;
  v_remaining := v_adv.given_amount + v_new_topup - v_new_accounted - v_new_returned;

  IF v_remaining <= 0 THEN
    v_new_adv_status := 'SUDAH_DIPERTANGGUNGJAWABKAN';
  ELSIF v_new_accounted > 0 THEN
    v_new_adv_status := 'ADA_SISA_DIKEMBALIKAN';
  ELSE
    v_new_adv_status := 'SEBAGIAN_DIPERTANGGUNGJAWABKAN';
  END IF;

  UPDATE public.advance_records
  SET accounted_amount = v_new_accounted,
      returned_amount = v_new_returned,
      topup_amount = v_new_topup,
      status = v_new_adv_status
  WHERE id = v_adv.id;

  INSERT INTO public.audit_logs (actor_id, actor_email, actor_role, module, action, entity_type, entity_id, summary, after_data)
  VALUES (
    auth.uid(), v_actor_email, v_actor_role, 'Buku Pembantu Panjar', 'VERIFY_ADVANCE_' || v_acct.entry_kind, 'advance_accountabilities', v_acct.id::text,
    format('Memverifikasi & membukukan %s panjar %s sebesar %s', v_acct.entry_kind, v_adv.advance_number, v_acct.amount),
    jsonb_build_object('advance_number', v_adv.advance_number, 'amount', v_acct.amount, 'remaining_panjar', v_remaining)
  );

  RETURN v_acct;
END;
$$;

-- 14F2. Posting Pemungutan Pajak Mandiri ke BKU & Buku Pembantu Pajak
CREATE OR REPLACE FUNCTION public.post_tax_collection_to_bookkeeping(target_tax_id uuid)
RETURNS public.bookkeeping_posting_batches
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tax public.tax_records%ROWTYPE;
  v_tx public.transactions%ROWTYPE;
  v_period public.bookkeeping_periods%ROWTYPE;
  v_batch public.bookkeeping_posting_batches%ROWTYPE;
  v_bidang text;
  v_idem text;
  v_batch_no text;
  v_collect_date date;
BEGIN
  IF NOT public.is_bpp() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya BPP yang berwenang membukukan pemungutan pajak.';
  END IF;

  v_bidang := public.current_user_bidang();
  SELECT * INTO v_tax FROM public.tax_records WHERE id = target_tax_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Data pajak tidak ditemukan.';
  END IF;

  v_idem := 'POST:TAX_COLLECTION:' || v_tax.id::text;
  IF EXISTS (
    SELECT 1 FROM public.bookkeeping_posting_batches
    WHERE idempotency_key = v_idem AND bookkeeping_status = 'SUDAH_DIBUKUKAN'
  ) THEN
    RAISE EXCEPTION 'Pemungutan pajak ini sudah dibukukan sebelumnya.';
  END IF;

  SELECT * INTO v_tx FROM public.transactions WHERE id = v_tax.transaction_id;
  v_collect_date := COALESCE(v_tax.collected_at, v_tx.tx_date);
  v_period := public.ensure_open_bookkeeping_period(v_tx.fiscal_year_id, v_collect_date, v_bidang);
  v_batch_no := format('BCH-PJK-PGT-%s-%s', to_char(v_collect_date, 'YYYYMMDD'), upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5)));

  INSERT INTO public.bookkeeping_posting_batches (
    batch_number, fiscal_year_id, period_id, bidang, source_type, source_id, idempotency_key,
    event_type, posting_date, description, total_receipt, total_expense, posted_by
  )
  VALUES (
    v_batch_no, v_tx.fiscal_year_id, v_period.id, v_bidang, 'TAX_COLLECTION', v_tax.id, v_idem,
    'PEMUNGUTAN_PAJAK', v_collect_date,
    format('Pemungutan %s atas %s', v_tax.tax_type, v_tx.tx_number),
    v_tax.tax_amount, 0, auth.uid()
  )
  RETURNING * INTO v_batch;

  PERFORM public.insert_bookkeeping_row(
    v_batch.id, v_tx.fiscal_year_id, v_period.id, v_bidang, 'BKU', 'PEMUNGUTAN_PAJAK',
    'TAX_COLLECTION', v_tax.id, v_tx.tx_number, v_collect_date,
    COALESCE(NULLIF(v_tax.withholding_number, ''), v_tx.tx_number),
    format('Pungut/Potong %s (%s)', v_tax.tax_type, v_tx.description),
    'Pemungutan Pajak', v_tx.mechanism, v_tx.payment_method,
    v_tx.funding_source_id, v_tx.sub_activity_id, v_tx.account_id, NULL, NULL, v_tax.id, NULL,
    v_tax.tax_amount, 0, false, false
  );

  PERFORM public.insert_bookkeeping_row(
    v_batch.id, v_tx.fiscal_year_id, v_period.id, v_bidang, 'PAJAK', 'PEMUNGUTAN_PAJAK',
    'TAX_COLLECTION', v_tax.id, v_tx.tx_number, v_collect_date,
    COALESCE(NULLIF(v_tax.withholding_number, ''), v_tx.tx_number),
    format('Pemungutan %s (%s)', v_tax.tax_type, v_tx.description),
    'Pemungutan Pajak', v_tx.mechanism, v_tx.payment_method,
    v_tx.funding_source_id, v_tx.sub_activity_id, v_tx.account_id, NULL, NULL, v_tax.id, NULL,
    v_tax.tax_amount, 0, false, false
  );

  UPDATE public.tax_records
  SET collection_bookkeeping_status = 'SUDAH_DIBUKUKAN'
  WHERE id = v_tax.id;

  RETURN v_batch;
END;
$$;

-- 14F3. Posting Pengembalian Sisa TU ke RKUD (BKU Pengeluaran + Bank Pengeluaran)
CREATE OR REPLACE FUNCTION public.post_tu_refund_to_bookkeeping(
  target_payment_id uuid,
  target_bank_account_id uuid DEFAULT NULL
)
RETURNS public.bookkeeping_posting_batches
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pay public.transaction_payments%ROWTYPE;
  v_period public.bookkeeping_periods%ROWTYPE;
  v_batch public.bookkeeping_posting_batches%ROWTYPE;
  v_bidang text;
  v_bank_id uuid;
  v_idem text;
  v_batch_no text;
BEGIN
  IF NOT public.is_bpp() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya BPP yang berwenang membukukan pengembalian sisa TU.';
  END IF;

  v_bidang := public.current_user_bidang();
  SELECT * INTO v_pay FROM public.transaction_payments WHERE id = target_payment_id FOR UPDATE;
  IF NOT FOUND OR v_pay.status <> 'TERCATAT' OR v_pay.payment_type <> 'PENGEMBALIAN_SISA_TU' THEN
    RAISE EXCEPTION 'Dokumen pengembalian sisa TU aktif tidak ditemukan.';
  END IF;

  v_idem := 'POST:TU_REFUND:' || v_pay.id::text;
  IF EXISTS (
    SELECT 1 FROM public.bookkeeping_posting_batches
    WHERE idempotency_key = v_idem AND bookkeeping_status = 'SUDAH_DIBUKUKAN'
  ) THEN
    RAISE EXCEPTION 'Pengembalian sisa TU % sudah dibukukan.', v_pay.payment_number;
  END IF;

  v_bank_id := COALESCE(target_bank_account_id, (SELECT id FROM public.bank_accounts WHERE bidang = v_bidang AND is_active = true ORDER BY is_default DESC LIMIT 1));
  v_period := public.ensure_open_bookkeeping_period(v_pay.fiscal_year_id, v_pay.payment_date, v_bidang);
  v_batch_no := format('BCH-RTU-%s-%s', to_char(v_pay.payment_date, 'YYYYMMDD'), upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5)));

  INSERT INTO public.bookkeeping_posting_batches (
    batch_number, fiscal_year_id, period_id, bidang, source_type, source_id, idempotency_key,
    event_type, posting_date, description, total_receipt, total_expense, posted_by
  )
  VALUES (
    v_batch_no, v_pay.fiscal_year_id, v_period.id, v_bidang, 'TU_REFUND', v_pay.id, v_idem,
    'PENGEMBALIAN_SISA_TU', v_pay.payment_date,
    format('Pengembalian Sisa TU %s ke RKUD', v_pay.payment_number),
    0, v_pay.net_amount, auth.uid()
  )
  RETURNING * INTO v_batch;

  PERFORM public.insert_bookkeeping_row(
    v_batch.id, v_pay.fiscal_year_id, v_period.id, v_bidang, 'BKU', 'PENGEMBALIAN_SISA_TU',
    'TU_REFUND', v_pay.id, v_pay.payment_number, v_pay.payment_date, COALESCE(NULLIF(v_pay.reference_number, ''), v_pay.payment_number),
    format('Setor Pengembalian Sisa TU (%s) ke RKUD', v_pay.payment_number),
    'Pengembalian Sisa TU', 'TU', v_pay.payment_method,
    v_pay.funding_source_id, NULL, NULL, v_bank_id, NULL, NULL, NULL,
    0, v_pay.net_amount, false, false
  );

  PERFORM public.insert_bookkeeping_row(
    v_batch.id, v_pay.fiscal_year_id, v_period.id, v_bidang, 'BANK', 'PENGEMBALIAN_SISA_TU',
    'TU_REFUND', v_pay.id, v_pay.payment_number, v_pay.payment_date, COALESCE(NULLIF(v_pay.reference_number, ''), v_pay.payment_number),
    format('Transfer Pengembalian Sisa TU (%s) ke RKUD', v_pay.payment_number),
    'Pengembalian Sisa TU', 'TU', v_pay.payment_method,
    v_pay.funding_source_id, NULL, NULL, v_bank_id, NULL, NULL, NULL,
    0, v_pay.net_amount, false, false
  );

  RETURN v_batch;
END;
$$;

-- 14G. Koreksi / Pembalikan Pembukuan (Reversal Journal dengan Jejak Audit)
CREATE OR REPLACE FUNCTION public.reverse_bookkeeping_batch(
  target_batch_id uuid,
  reason_text text
)
RETURNS public.bookkeeping_posting_batches
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_orig public.bookkeeping_posting_batches%ROWTYPE;
  v_period public.bookkeeping_periods%ROWTYPE;
  v_rev public.bookkeeping_posting_batches%ROWTYPE;
  v_bidang text;
  v_rev_no text;
  v_actor_email text;
  v_actor_role text;
  rec RECORD;
BEGIN
  IF NOT public.is_bpp() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya BPP yang berwenang melakukan koreksi pembukuan.';
  END IF;
  IF length(trim(COALESCE(reason_text, ''))) < 5 THEN
    RAISE EXCEPTION 'Alasan koreksi pembukuan wajib diisi minimal 5 karakter.';
  END IF;

  v_bidang := public.current_user_bidang();
  SELECT email, role INTO v_actor_email, v_actor_role FROM public.profiles WHERE id = auth.uid();

  SELECT * INTO v_orig FROM public.bookkeeping_posting_batches WHERE id = target_batch_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Batch pembukuan sumber tidak ditemukan.';
  END IF;
  IF v_orig.bookkeeping_status <> 'SUDAH_DIBUKUKAN' THEN
    RAISE EXCEPTION 'Batch % sudah berstatus % dan tidak dapat dibalik ulang.', v_orig.batch_number, v_orig.bookkeeping_status;
  END IF;

  v_period := public.ensure_open_bookkeeping_period(v_orig.fiscal_year_id, v_orig.posting_date, v_bidang);

  v_rev_no := format('REV-%s-%s', to_char(CURRENT_DATE, 'YYYYMMDD'), upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5)));

  INSERT INTO public.bookkeeping_posting_batches (
    batch_number, fiscal_year_id, period_id, bidang, source_type, source_id, idempotency_key,
    event_type, posting_date, description, total_receipt, total_expense,
    bookkeeping_status, reversed_batch_id, correction_reason, posted_by
  )
  VALUES (
    v_rev_no, v_orig.fiscal_year_id, v_period.id, v_bidang, 'CORRECTION_REVERSAL', v_orig.id,
    'REV:' || v_orig.id::text,
    'KOREKSI_PEMBALIKAN', CURRENT_DATE,
    format('[Koreksi Pembalikan %s] %s', v_orig.batch_number, trim(reason_text)),
    v_orig.total_expense, v_orig.total_receipt,
    'SUDAH_DIBUKUKAN', v_orig.id, trim(reason_text), auth.uid()
  )
  RETURNING * INTO v_rev;

  FOR rec IN
    SELECT * FROM public.bookkeeping_entries WHERE batch_id = v_orig.id ORDER BY sequence_no ASC
  LOOP
    PERFORM public.insert_bookkeeping_row(
      v_rev.id, rec.fiscal_year_id, v_period.id, v_bidang, rec.book_type, 'KOREKSI_PEMBALIKAN',
      'CORRECTION_REVERSAL', rec.source_id, rec.source_number, CURRENT_DATE, rec.proof_number,
      format('[Pembalikan %s] %s — Alasan: %s', rec.entry_code, rec.description, trim(reason_text)),
      'Koreksi Pembalikan', rec.mechanism, rec.payment_method,
      rec.funding_source_id, rec.sub_activity_id, rec.account_id, rec.bank_account_id, rec.cash_account_id,
      rec.tax_record_id, rec.advance_id,
      rec.expense_amount, rec.receipt_amount,
      rec.is_ls_non_cash, rec.is_cash_shift, rec.id, trim(reason_text)
    );
  END LOOP;

  UPDATE public.bookkeeping_posting_batches
  SET bookkeeping_status = 'DIKOREKSI',
      correction_reason = trim(reason_text)
  WHERE id = v_orig.id;

  UPDATE public.bookkeeping_entries
  SET bookkeeping_status = 'DIKOREKSI',
      correction_reason = trim(reason_text)
  WHERE batch_id = v_orig.id;

  IF v_orig.source_type = 'TRANSACTION' AND v_orig.source_id IS NOT NULL THEN
    UPDATE public.transactions
    SET bookkeeping_status = 'DIKOREKSI',
        is_locked_for_bookkeeping = false
    WHERE id = v_orig.source_id;
  ELSIF v_orig.source_type = 'FUND_RECEIPT' AND v_orig.source_id IS NOT NULL THEN
    UPDATE public.fund_receipts
    SET bookkeeping_status = 'DIKOREKSI'
    WHERE id = v_orig.source_id;
  END IF;

  INSERT INTO public.audit_logs (actor_id, actor_email, actor_role, module, action, entity_type, entity_id, summary, before_data, after_data)
  VALUES (
    auth.uid(), v_actor_email, v_actor_role, 'Koreksi Pembukuan', 'REVERSE_BATCH', 'bookkeeping_posting_batches', v_orig.id::text,
    format('Membuat jurnal pembalikan %s atas batch %s — Alasan: %s', v_rev.batch_number, v_orig.batch_number, trim(reason_text)),
    jsonb_build_object('batch_number', v_orig.batch_number, 'status', v_orig.bookkeeping_status),
    jsonb_build_object('reversal_batch', v_rev.batch_number, 'reason', trim(reason_text))
  );

  RETURN v_rev;
END;
$$;

-- 14H. Penutupan Buku Bulanan & Penguncian Periode serta Buka Kembali Terotorisasi
CREATE OR REPLACE FUNCTION public.close_bookkeeping_period(
  target_fy_id uuid,
  p_year integer,
  p_month integer,
  p_bank_statement_balance numeric,
  p_physical_cash_count numeric,
  p_reconciliation_notes text DEFAULT '',
  p_discrepancy_notes text DEFAULT '',
  p_lock_now boolean DEFAULT true
)
RETURNS public.bookkeeping_periods
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_bidang text;
  v_period public.bookkeeping_periods%ROWTYPE;
  v_open_bank_acct numeric(18,2);
  v_open_cash_acct numeric(18,2);
  v_bku_open numeric(18,2);
  v_bank_open numeric(18,2);
  v_cash_open numeric(18,2);
  v_tax_open numeric(18,2);
  v_adv_open numeric(18,2);
  v_bku_rec numeric(18,2);
  v_bku_exp numeric(18,2);
  v_bku_end numeric(18,2);
  v_bank_end numeric(18,2);
  v_cash_end numeric(18,2);
  v_tax_end numeric(18,2);
  v_adv_end numeric(18,2);
  v_start_date date;
  v_end_date date;
  v_actor_email text;
  v_actor_role text;
BEGIN
  IF NOT public.is_bpp() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya BPP yang berwenang menutup buku bulanan.';
  END IF;

  v_bidang := public.current_user_bidang();
  SELECT email, role INTO v_actor_email, v_actor_role FROM public.profiles WHERE id = auth.uid();

  v_start_date := make_date(p_year, p_month, 1);
  v_end_date := (v_start_date + interval '1 month - 1 day')::date;
  v_period := public.ensure_open_bookkeeping_period(target_fy_id, v_start_date, v_bidang);

  SELECT COALESCE(SUM(opening_balance), 0) INTO v_open_bank_acct
  FROM public.bank_accounts WHERE bidang = v_bidang AND is_active = true AND (fiscal_year_id IS NULL OR fiscal_year_id = target_fy_id);

  SELECT COALESCE(SUM(opening_balance), 0) INTO v_open_cash_acct
  FROM public.cash_accounts WHERE bidang = v_bidang AND is_active = true AND (fiscal_year_id IS NULL OR fiscal_year_id = target_fy_id);

  SELECT (v_open_bank_acct + v_open_cash_acct) + COALESCE(SUM(receipt_amount - expense_amount), 0) INTO v_bku_open
  FROM public.bookkeeping_entries WHERE fiscal_year_id = target_fy_id AND bidang = v_bidang AND book_type = 'BKU' AND entry_date < v_start_date;

  SELECT v_open_bank_acct + COALESCE(SUM(receipt_amount - expense_amount), 0) INTO v_bank_open
  FROM public.bookkeeping_entries WHERE fiscal_year_id = target_fy_id AND bidang = v_bidang AND book_type = 'BANK' AND entry_date < v_start_date;

  SELECT v_open_cash_acct + COALESCE(SUM(receipt_amount - expense_amount), 0) INTO v_cash_open
  FROM public.bookkeeping_entries WHERE fiscal_year_id = target_fy_id AND bidang = v_bidang AND book_type = 'KAS_TUNAI' AND entry_date < v_start_date;

  SELECT COALESCE(SUM(receipt_amount - expense_amount), 0) INTO v_tax_open
  FROM public.bookkeeping_entries WHERE fiscal_year_id = target_fy_id AND bidang = v_bidang AND book_type = 'PAJAK' AND entry_date < v_start_date;

  SELECT COALESCE(SUM(expense_amount - receipt_amount), 0) INTO v_adv_open
  FROM public.bookkeeping_entries WHERE fiscal_year_id = target_fy_id AND bidang = v_bidang AND book_type = 'PANJAR' AND entry_date < v_start_date;

  SELECT COALESCE(SUM(receipt_amount), 0), COALESCE(SUM(expense_amount), 0)
  INTO v_bku_rec, v_bku_exp
  FROM public.bookkeeping_entries
  WHERE fiscal_year_id = target_fy_id AND bidang = v_bidang AND book_type = 'BKU'
    AND EXTRACT(YEAR FROM entry_date) = p_year AND EXTRACT(MONTH FROM entry_date) = p_month;

  SELECT (v_open_bank_acct + v_open_cash_acct) + COALESCE(SUM(receipt_amount - expense_amount), 0) INTO v_bku_end
  FROM public.bookkeeping_entries
  WHERE fiscal_year_id = target_fy_id AND bidang = v_bidang AND book_type = 'BKU' AND entry_date <= v_end_date;

  SELECT v_open_bank_acct + COALESCE(SUM(receipt_amount - expense_amount), 0) INTO v_bank_end
  FROM public.bookkeeping_entries
  WHERE fiscal_year_id = target_fy_id AND bidang = v_bidang AND book_type = 'BANK' AND entry_date <= v_end_date;

  SELECT v_open_cash_acct + COALESCE(SUM(receipt_amount - expense_amount), 0) INTO v_cash_end
  FROM public.bookkeeping_entries
  WHERE fiscal_year_id = target_fy_id AND bidang = v_bidang AND book_type = 'KAS_TUNAI' AND entry_date <= v_end_date;

  SELECT COALESCE(SUM(receipt_amount - expense_amount), 0) INTO v_tax_end
  FROM public.bookkeeping_entries
  WHERE fiscal_year_id = target_fy_id AND bidang = v_bidang AND book_type = 'PAJAK' AND entry_date <= v_end_date;

  SELECT COALESCE(SUM(expense_amount - receipt_amount), 0) INTO v_adv_end
  FROM public.bookkeeping_entries
  WHERE fiscal_year_id = target_fy_id AND bidang = v_bidang AND book_type = 'PANJAR' AND entry_date <= v_end_date;

  UPDATE public.bookkeeping_periods
  SET opening_bku_balance = v_bku_open,
      opening_bank_balance = v_bank_open,
      opening_cash_balance = v_cash_open,
      opening_tax_balance = v_tax_open,
      opening_advance_balance = v_adv_open,
      total_receipts = v_bku_rec,
      total_expenses = v_bku_exp,
      closing_bku_balance = v_bku_end,
      closing_bank_balance = v_bank_end,
      closing_cash_balance = v_cash_end,
      closing_tax_balance = v_tax_end,
      closing_advance_balance = v_adv_end,
      bank_statement_balance = COALESCE(p_bank_statement_balance, v_bank_end),
      physical_cash_count = COALESCE(p_physical_cash_count, v_cash_end),
      reconciliation_notes = trim(COALESCE(p_reconciliation_notes, '')),
      discrepancy_notes = trim(COALESCE(p_discrepancy_notes, '')),
      status = CASE WHEN p_lock_now THEN 'DITUTUP' ELSE 'DRAFT_PENUTUPAN' END,
      closed_by = CASE WHEN p_lock_now THEN auth.uid() ELSE closed_by END,
      closed_at = CASE WHEN p_lock_now THEN now() ELSE closed_at END
  WHERE id = v_period.id
  RETURNING * INTO v_period;

  INSERT INTO public.audit_logs (actor_id, actor_email, actor_role, module, action, entity_type, entity_id, summary, after_data)
  VALUES (
    auth.uid(), v_actor_email, v_actor_role, 'Penutupan Buku',
    CASE WHEN p_lock_now THEN 'CLOSE_AND_LOCK_PERIOD' ELSE 'SAVE_CLOSING_DRAFT' END,
    'bookkeeping_periods', v_period.id::text,
    format('%s periode %s — Saldo BKU %s, Bank %s, Kas %s', CASE WHEN p_lock_now THEN 'Menutup & mengunci' ELSE 'Menyimpan draft penutupan' END, v_period.period_label, v_bku_end, v_bank_end, v_cash_end),
    jsonb_build_object('period_code', v_period.period_code, 'status', v_period.status, 'closing_bku_balance', v_bku_end)
  );

  RETURN v_period;
END;
$$;

CREATE OR REPLACE FUNCTION public.reopen_bookkeeping_period(
  target_period_id uuid,
  reason_text text
)
RETURNS public.bookkeeping_periods
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_period public.bookkeeping_periods%ROWTYPE;
  v_actor_email text;
  v_actor_role text;
BEGIN
  IF NOT public.is_bpp() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya BPP berwenang yang dapat membuka kembali periode terkunci.';
  END IF;
  IF length(trim(COALESCE(reason_text, ''))) < 8 THEN
    RAISE EXCEPTION 'Alasan pembukaan kembali periode wajib diisi minimal 8 karakter untuk jejak audit.';
  END IF;

  SELECT email, role INTO v_actor_email, v_actor_role FROM public.profiles WHERE id = auth.uid();

  PERFORM set_config('smartbpp.allow_period_reopen', 'true', true);

  UPDATE public.bookkeeping_periods
  SET status = 'DIBUKA_KEMBALI',
      reopened_by = auth.uid(),
      reopened_at = now(),
      reopen_reason = trim(reason_text)
  WHERE id = target_period_id
  RETURNING * INTO v_period;

  PERFORM set_config('smartbpp.allow_period_reopen', 'false', true);

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Periode pembukuan tidak ditemukan.';
  END IF;

  INSERT INTO public.audit_logs (actor_id, actor_email, actor_role, module, action, entity_type, entity_id, summary, after_data)
  VALUES (
    auth.uid(), v_actor_email, v_actor_role, 'Penutupan Buku', 'REOPEN_PERIOD', 'bookkeeping_periods', v_period.id::text,
    format('Membuka kembali periode %s — Alasan: %s', v_period.period_label, trim(reason_text)),
    jsonb_build_object('period_code', v_period.period_code, 'reopen_reason', trim(reason_text))
  );

  RETURN v_period;
END;
$$;

-- ============================================================================
-- 15. ROW LEVEL SECURITY (RLS) FASE 5
-- ============================================================================
ALTER TABLE public.bank_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookkeeping_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_examinations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.advance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.advance_accountabilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookkeeping_posting_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookkeeping_entries ENABLE ROW LEVEL SECURITY;

-- Bank Accounts & Cash Accounts (Khusus BPP dalam bidangnya)
DROP POLICY IF EXISTS "bank_accounts_bpp_all" ON public.bank_accounts;
CREATE POLICY "bank_accounts_bpp_all" ON public.bank_accounts
FOR ALL TO authenticated
USING (public.is_bpp_in_bidang(bidang))
WITH CHECK (public.is_bpp_in_bidang(bidang));

DROP POLICY IF EXISTS "cash_accounts_bpp_all" ON public.cash_accounts;
CREATE POLICY "cash_accounts_bpp_all" ON public.cash_accounts
FOR ALL TO authenticated
USING (public.is_bpp_in_bidang(bidang))
WITH CHECK (public.is_bpp_in_bidang(bidang));

-- Bookkeeping Periods, Cash Examinations, Cash Transfers, Posting Batches, Entries (Eksklusif BPP per bidang; PPTK dilarang ubah/hapus)
DROP POLICY IF EXISTS "bk_periods_bpp_all" ON public.bookkeeping_periods;
CREATE POLICY "bk_periods_bpp_all" ON public.bookkeeping_periods
FOR ALL TO authenticated
USING (public.is_bpp_in_bidang(bidang))
WITH CHECK (public.is_bpp_in_bidang(bidang));

DROP POLICY IF EXISTS "cash_examinations_bpp_all" ON public.cash_examinations;
CREATE POLICY "cash_examinations_bpp_all" ON public.cash_examinations
FOR ALL TO authenticated
USING (public.is_bpp_in_bidang(bidang))
WITH CHECK (public.is_bpp_in_bidang(bidang));

DROP POLICY IF EXISTS "cash_transfers_bpp_all" ON public.cash_transfers;
CREATE POLICY "cash_transfers_bpp_all" ON public.cash_transfers
FOR ALL TO authenticated
USING (public.is_bpp_in_bidang(bidang))
WITH CHECK (public.is_bpp_in_bidang(bidang));

DROP POLICY IF EXISTS "bk_batches_bpp_select" ON public.bookkeeping_posting_batches;
CREATE POLICY "bk_batches_bpp_select" ON public.bookkeeping_posting_batches
FOR SELECT TO authenticated
USING (public.is_bpp_in_bidang(bidang));

DROP POLICY IF EXISTS "bk_entries_bpp_select" ON public.bookkeeping_entries;
CREATE POLICY "bk_entries_bpp_select" ON public.bookkeeping_entries
FOR SELECT TO authenticated
USING (public.is_bpp_in_bidang(bidang));

-- Advance Records RLS (BPP baca & kelola semua di bidangnya; PPTK hanya boleh membaca panjarnya sendiri)
DROP POLICY IF EXISTS "advance_records_select_scoped" ON public.advance_records;
CREATE POLICY "advance_records_select_scoped" ON public.advance_records
FOR SELECT TO authenticated
USING (
  public.is_bpp_in_bidang(bidang)
  OR (public.is_active_user() AND pptk_id = auth.uid())
);

DROP POLICY IF EXISTS "advance_records_bpp_write" ON public.advance_records;
CREATE POLICY "advance_records_bpp_write" ON public.advance_records
FOR ALL TO authenticated
USING (public.is_bpp_in_bidang(bidang))
WITH CHECK (public.is_bpp_in_bidang(bidang));

-- Advance Accountabilities RLS (BPP verifikasi semua; PPTK boleh mengajukan rincian pertanggungjawaban panjar miliknya)
DROP POLICY IF EXISTS "advance_acct_select_scoped" ON public.advance_accountabilities;
CREATE POLICY "advance_acct_select_scoped" ON public.advance_accountabilities
FOR SELECT TO authenticated
USING (
  public.is_bpp()
  OR EXISTS (
    SELECT 1 FROM public.advance_records ar
    WHERE ar.id = advance_id AND ar.pptk_id = auth.uid()
  )
);

DROP POLICY IF EXISTS "advance_acct_insert_scoped" ON public.advance_accountabilities;
CREATE POLICY "advance_acct_insert_scoped" ON public.advance_accountabilities
FOR INSERT TO authenticated
WITH CHECK (
  public.is_bpp()
  OR (
    public.is_active_user()
    AND entry_kind = 'PERTANGGUNGJAWABAN'
    AND verification_status = 'MENUNGGU'
    AND EXISTS (
      SELECT 1 FROM public.advance_records ar
      WHERE ar.id = advance_id AND ar.pptk_id = auth.uid()
    )
  )
);

DROP POLICY IF EXISTS "advance_acct_bpp_update" ON public.advance_accountabilities;
CREATE POLICY "advance_acct_bpp_update" ON public.advance_accountabilities
FOR UPDATE TO authenticated
USING (public.is_bpp())
WITH CHECK (public.is_bpp());

-- ============================================================================
-- 16. REALTIME PUBLICATION FASE 5
-- ============================================================================
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'bank_accounts',
    'cash_accounts',
    'bookkeeping_periods',
    'cash_examinations',
    'cash_transfers',
    'advance_records',
    'advance_accountabilities',
    'bookkeeping_posting_batches',
    'bookkeeping_entries'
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
