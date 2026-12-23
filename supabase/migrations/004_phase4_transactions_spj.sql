-- ============================================================================
-- SMART BPP - FASE 4: PENGELOLAAN TRANSAKSI, PEMBAYARAN & PERTANGGUNGJAWABAN SPJ
-- Jalankan setelah 001_phase1_schema.sql, 002_phase2_integration.sql, dan 003_phase3_budget_dpa.sql
-- ============================================================================

-- 1. MASTER KATEGORI BELANJA (DAPAT DIKELOLA BPP)
CREATE TABLE IF NOT EXISTS public.master_expense_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  description text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.master_expense_categories (name, description) VALUES
  ('Perjalanan Dinas', 'Belanja perjalanan dinas dalam dan luar daerah'),
  ('ATK dan Bahan Habis Pakai', 'Alat tulis kantor, bahan cetak, dan perlengkapan habis pakai'),
  ('Makan/Minum Rapat', 'Konsumsi rapat koordinasi dan kegiatan bidang'),
  ('Honorarium', 'Honorarium narasumber, panitia, dan pelaksana kegiatan'),
  ('Kegiatan/Program', 'Belanja operasional pelaksanaan kegiatan program kesehatan'),
  ('Jasa dan Lainnya', 'Jasa pihak ketiga, sewa, pemeliharaan, dan operasional lainnya'),
  ('Belanja Modal', 'Pengadaan aset tetap dan peralatan/mesin')
ON CONFLICT (name) DO NOTHING;

-- 2. MASTER TARIF PAJAK DINAMIS (TIDAK DIKUNCI DI FRONTEND)
CREATE TABLE IF NOT EXISTS public.master_tax_rates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  tax_type text NOT NULL,
  rate_percent numeric(6, 3) NOT NULL DEFAULT 0 CHECK (rate_percent >= 0 AND rate_percent <= 100),
  dpp_formula text NOT NULL CHECK (dpp_formula IN ('BRUTO', 'DPP_PPN_11_12', 'MANUAL')) DEFAULT 'BRUTO',
  default_expense_category text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.master_tax_rates (code, name, tax_type, rate_percent, dpp_formula, default_expense_category, description) VALUES
  ('NON_PAJAK', 'Bebas / Tidak Terkena Pajak (0%)', 'Bebas Pajak', 0, 'BRUTO', '', 'Untuk belanja yang tidak dipotong/dipungut pajak'),
  ('PPH21_5', 'PPh Pasal 21 (Tarif 5%)', 'PPh 21', 5, 'BRUTO', 'Honorarium', 'Pemotongan honorarium ASN Gol III / non-ASN sesuai ketentuan berlaku'),
  ('PPH21_15', 'PPh Pasal 21 (Tarif 15%)', 'PPh 21', 15, 'BRUTO', 'Honorarium', 'Pemotongan honorarium pejabat/ASN Gol IV sesuai ketentuan berlaku'),
  ('PPH22_1_5', 'PPh Pasal 22 Barang (1.5%)', 'PPh 22', 1.5, 'DPP_PPN_11_12', 'ATK dan Bahan Habis Pakai', 'Pemungutan belanja pengadaan barang di atas batas ketentuan'),
  ('PPH23_2', 'PPh Pasal 23 Jasa (2%)', 'PPh 23', 2, 'BRUTO', 'Jasa dan Lainnya', 'Pemotongan atas jasa teknik/manajemen/katering/konsultansi'),
  ('PPN_11', 'PPN Dalam Negeri (11%)', 'PPN', 11, 'DPP_PPN_11_12', 'Belanja Modal', 'Pemungutan PPN atas penyerahan BKP/JKP kena pajak'),
  ('PPH4_2_10', 'PPh Final Pasal 4 Ayat (2) (10%)', 'PPh Final 4(2)', 10, 'BRUTO', 'Jasa dan Lainnya', 'Sewa tanah/bangunan atau jasa konstruksi tertentu')
ON CONFLICT (code) DO NOTHING;

-- 3. MASTER JENIS DOKUMEN SPJ & CHECKLIST DINAMIS
CREATE TABLE IF NOT EXISTS public.master_document_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL UNIQUE,
  document_group text NOT NULL CHECK (
    document_group IN ('Dokumen Pengajuan', 'Dokumen Pelaksanaan', 'Dokumen Pembayaran', 'Dokumen Pertanggungjawaban')
  ),
  description text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.master_document_types (code, name, document_group, description) VALUES
  ('NOTA_DINAS', 'Nota Dinas / Surat Pengajuan', 'Dokumen Pengajuan', 'Surat pengajuan kebutuhan kegiatan dari PPTK'),
  ('RINCIAN_KEBUTUHAN', 'Rincian Kebutuhan Belanja', 'Dokumen Pengajuan', 'Daftar rincian volume, satuan, dan estimasi harga'),
  ('DOK_PENDUKUNG', 'Dokumen Pendukung Kegiatan', 'Dokumen Pengajuan', 'Kerangka acuan kerja / telaahan / proposal pendukung'),
  ('SURAT_TUGAS', 'Surat Tugas', 'Dokumen Pelaksanaan', 'Surat tugas perjalanan dinas atau pelaksana kegiatan'),
  ('UNDANGAN', 'Surat Undangan', 'Dokumen Pelaksanaan', 'Undangan rapat/kegiatan resmi'),
  ('DAFTAR_HADIR', 'Daftar Hadir', 'Dokumen Pelaksanaan', 'Daftar hadir peserta/narasumber rapat atau kegiatan'),
  ('DOKUMENTASI_FOTO', 'Dokumentasi Foto', 'Dokumen Pelaksanaan', 'Dokumentasi visual pelaksanaan kegiatan'),
  ('LAPORAN_PELAKSANAAN', 'Laporan Pelaksanaan', 'Dokumen Pelaksanaan', 'Laporan hasil pelaksanaan kegiatan/perjalanan dinas'),
  ('KUITANSI', 'Kuitansi', 'Dokumen Pembayaran', 'Kuitansi pembayaran bermeterai/sah'),
  ('NOTA', 'Nota / Struk Pembelian', 'Dokumen Pembayaran', 'Nota pembelian toko/penyedia'),
  ('INVOICE', 'Invoice / Faktur', 'Dokumen Pembayaran', 'Faktur penagihan resmi penyedia'),
  ('BUKTI_TRANSFER', 'Bukti Transfer / Pembayaran', 'Dokumen Pembayaran', 'Resi transfer bank atau bukti serah tunai'),
  ('BUKTI_PAJAK', 'Bukti Pajak / Billing / NTPN', 'Dokumen Pembayaran', 'Kode billing dan NTPN setor pajak'),
  ('LAPORAN_KEGIATAN', 'Laporan Kegiatan', 'Dokumen Pertanggungjawaban', 'Laporan pertanggungjawaban akhir kegiatan'),
  ('BERITA_ACARA', 'Berita Acara (BAST / BAP)', 'Dokumen Pertanggungjawaban', 'Berita acara serah terima barang/jasa atau pemeriksaan'),
  ('BUKTI_PEMBELIAN', 'Bukti Pembelian', 'Dokumen Pertanggungjawaban', 'Bukti pembelian barang/jasa sesuai ketentuan pengadaan'),
  ('BUKTI_PENERIMAAN', 'Bukti Penerimaan Barang/Jasa', 'Dokumen Pertanggungjawaban', 'Tanda terima barang/jasa oleh unit penerima'),
  ('DOKUMEN_LAIN', 'Dokumen Lain', 'Dokumen Pertanggungjawaban', 'Dokumen pertanggungjawaban tambahan')
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.spj_document_checklists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_category text NOT NULL,
  mechanism text NOT NULL CHECK (mechanism IN ('ALL', 'UP/GU', 'TU', 'LS')) DEFAULT 'ALL',
  document_type_id uuid NOT NULL REFERENCES public.master_document_types(id) ON DELETE CASCADE,
  is_required boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT true,
  notes text NOT NULL DEFAULT '',
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (expense_category, mechanism, document_type_id)
);

-- Seed checklist awal (dapat diubah oleh BPP kapan saja)
INSERT INTO public.spj_document_checklists (expense_category, mechanism, document_type_id, is_required, notes)
SELECT seed.cat, seed.mech, dt.id, seed.req, seed.notes
FROM (
  VALUES
    ('Perjalanan Dinas', 'ALL', 'SURAT_TUGAS', true, 'Wajib untuk perjalanan dinas'),
    ('Perjalanan Dinas', 'ALL', 'KUITANSI', true, 'Kuitansi/biaya perjalanan dinas'),
    ('Perjalanan Dinas', 'ALL', 'LAPORAN_PELAKSANAAN', true, 'Laporan hasil perjalanan dinas'),
    ('Perjalanan Dinas', 'ALL', 'BUKTI_TRANSFER', false, 'Jika pembayaran non-tunai'),
    ('ATK dan Bahan Habis Pakai', 'ALL', 'NOTA', true, 'Nota/faktur toko penyedia'),
    ('ATK dan Bahan Habis Pakai', 'ALL', 'KUITANSI', true, 'Kuitansi pembayaran'),
    ('ATK dan Bahan Habis Pakai', 'ALL', 'BUKTI_PENERIMAAN', true, 'Tanda terima barang habis pakai'),
    ('Makan/Minum Rapat', 'ALL', 'UNDANGAN', true, 'Undangan rapat'),
    ('Makan/Minum Rapat', 'ALL', 'DAFTAR_HADIR', true, 'Daftar hadir peserta rapat'),
    ('Makan/Minum Rapat', 'ALL', 'NOTA', true, 'Nota/invoice katering'),
    ('Makan/Minum Rapat', 'ALL', 'DOKUMENTASI_FOTO', false, 'Foto dokumentasi rapat'),
    ('Honorarium', 'ALL', 'SURAT_TUGAS', true, 'SK/Surat tugas penerima honor'),
    ('Honorarium', 'ALL', 'DAFTAR_HADIR', true, 'Daftar hadir/tanda terima honor'),
    ('Honorarium', 'ALL', 'KUITANSI', true, 'Kuitansi pembayaran honor'),
    ('Honorarium', 'ALL', 'BUKTI_PAJAK', true, 'Bukti potong/setor PPh 21'),
    ('Kegiatan/Program', 'ALL', 'NOTA_DINAS', true, 'Pengajuan kegiatan PPTK'),
    ('Kegiatan/Program', 'ALL', 'KUITANSI', true, 'Kuitansi pengeluaran'),
    ('Kegiatan/Program', 'ALL', 'LAPORAN_KEGIATAN', true, 'Laporan pelaksanaan kegiatan'),
    ('Jasa dan Lainnya', 'ALL', 'INVOICE', true, 'Invoice/tagihan penyedia jasa'),
    ('Jasa dan Lainnya', 'ALL', 'KUITANSI', true, 'Kuitansi pembayaran jasa'),
    ('Jasa dan Lainnya', 'ALL', 'BERITA_ACARA', true, 'Berita acara penyelesaian pekerjaan'),
    ('Belanja Modal', 'ALL', 'INVOICE', true, 'Faktur/invoice pengadaan aset'),
    ('Belanja Modal', 'ALL', 'BERITA_ACARA', true, 'Berita acara serah terima aset (BAST)'),
    ('Belanja Modal', 'ALL', 'BUKTI_PENERIMAAN', true, 'Bukti penerimaan barang modal'),
    ('Belanja Modal', 'ALL', 'BUKTI_PAJAK', true, 'Faktur/bukti setor pajak pengadaan')
) AS seed(cat, mech, doc_code, req, notes)
JOIN public.master_document_types dt ON dt.code = seed.doc_code
ON CONFLICT (expense_category, mechanism, document_type_id) DO NOTHING;

-- 4. TABEL PENGAJUAN BELANJA PPTK
CREATE TABLE IF NOT EXISTS public.expense_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  proposal_number text NOT NULL UNIQUE,
  proposal_date date NOT NULL DEFAULT CURRENT_DATE,
  needed_date date,
  fiscal_year_id uuid NOT NULL REFERENCES public.fiscal_years(id) ON DELETE RESTRICT,
  funding_source_id uuid NOT NULL REFERENCES public.funding_sources(id) ON DELETE RESTRICT,
  program_id uuid REFERENCES public.programs(id) ON DELETE RESTRICT,
  activity_id uuid REFERENCES public.activities(id) ON DELETE RESTRICT,
  sub_activity_id uuid NOT NULL REFERENCES public.sub_activities(id) ON DELETE RESTRICT,
  account_id uuid NOT NULL REFERENCES public.budget_accounts(id) ON DELETE RESTRICT,
  budget_detail_id uuid REFERENCES public.budget_details(id) ON DELETE SET NULL,
  pptk_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  title text NOT NULL,
  proposed_mechanism text NOT NULL CHECK (proposed_mechanism IN ('UP/GU', 'TU', 'LS')) DEFAULT 'UP/GU',
  pptk_notes text NOT NULL DEFAULT '',
  total_amount numeric(18, 2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  status text NOT NULL CHECK (
    status IN ('DRAFT', 'DIAJUKAN', 'DALAM_PEMERIKSAAN', 'DIKEMBALIKAN', 'DISETUJUI', 'DITOLAK', 'DIBATALKAN')
  ) DEFAULT 'DRAFT',
  verification_checklist jsonb NOT NULL DEFAULT '{
    "dpa_match": false,
    "account_match": false,
    "budget_available": false,
    "funding_source_match": false,
    "mechanism_match": false,
    "documents_complete": false,
    "value_reasonable": false
  }'::jsonb,
  verifier_note text NOT NULL DEFAULT '',
  verified_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  verified_at timestamptz,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.expense_proposal_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  proposal_id uuid NOT NULL REFERENCES public.expense_proposals(id) ON DELETE CASCADE,
  line_no integer NOT NULL DEFAULT 1,
  item_name text NOT NULL,
  volume numeric(14, 2) NOT NULL DEFAULT 1 CHECK (volume > 0),
  unit text NOT NULL DEFAULT 'Paket',
  unit_price numeric(18, 2) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  subtotal numeric(18, 2) GENERATED ALWAYS AS (volume * unit_price) STORED,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.expense_proposal_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  proposal_id uuid NOT NULL REFERENCES public.expense_proposals(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_name text NOT NULL DEFAULT '',
  actor_role text NOT NULL DEFAULT '',
  from_status text NOT NULL DEFAULT '',
  to_status text NOT NULL,
  checklist_snapshot jsonb,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 5. PERLUASAN TABEL TRANSACTIONS UNTUK PENGHUBUNG PENGAJUAN, PEMBAYARAN, SPJ & FASE 5
ALTER TABLE public.transactions
  DROP CONSTRAINT IF EXISTS transactions_expense_type_check;

ALTER TABLE public.transactions
  ADD CONSTRAINT transactions_expense_type_not_empty CHECK (length(trim(expense_type)) > 0);

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS proposal_id uuid REFERENCES public.expense_proposals(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS program_id uuid REFERENCES public.programs(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS activity_id uuid REFERENCES public.activities(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS recipient_identity text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS vendor_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS invoice_number text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS transfer_reference text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS destination_account text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS tax_type text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS tax_base numeric(18, 2) NOT NULL DEFAULT 0 CHECK (tax_base >= 0),
  ADD COLUMN IF NOT EXISTS tax_rate numeric(6, 3) NOT NULL DEFAULT 0 CHECK (tax_rate >= 0),
  ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'BELUM_DIBAYAR',
  ADD COLUMN IF NOT EXISTS paid_at timestamptz,
  ADD COLUMN IF NOT EXISTS paid_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS fund_receipt_id uuid REFERENCES public.fund_receipts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS spj_status text NOT NULL DEFAULT 'BELUM_LENGKAP',
  ADD COLUMN IF NOT EXISTS spj_verified_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS spj_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS spj_note text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS notes text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS is_locked_for_bookkeeping boolean NOT NULL DEFAULT false;

ALTER TABLE public.transactions
  DROP CONSTRAINT IF EXISTS transactions_payment_status_check;
ALTER TABLE public.transactions
  ADD CONSTRAINT transactions_payment_status_check CHECK (
    payment_status IN ('BELUM_DIBAYAR', 'DIBAYAR', 'BATAL')
  );

ALTER TABLE public.transactions
  DROP CONSTRAINT IF EXISTS transactions_spj_status_check;
ALTER TABLE public.transactions
  ADD CONSTRAINT transactions_spj_status_check CHECK (
    spj_status IN (
      'BELUM_LENGKAP',
      'MENUNGGU_PEMERIKSAAN',
      'DALAM_PERBAIKAN',
      'LENGKAP_ADMINISTRASI',
      'DITUTUP'
    )
  );

-- Sinkronkan payment_status awal untuk transaksi lama yang sudah DIBAYAR/DIPERTANGGUNGJAWABKAN/DIBUKUKAN
UPDATE public.transactions
SET payment_status = 'DIBAYAR'
WHERE status IN ('DIBAYAR', 'DIPERTANGGUNGJAWABKAN', 'DIBUKUKAN')
  AND payment_status = 'BELUM_DIBAYAR';

-- 6. TABEL PEMBAYARAN TRANSAKSI & PENGELOLAAN SISA TU
CREATE TABLE IF NOT EXISTS public.transaction_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_number text NOT NULL UNIQUE,
  transaction_id uuid REFERENCES public.transactions(id) ON DELETE RESTRICT,
  fund_receipt_id uuid REFERENCES public.fund_receipts(id) ON DELETE RESTRICT,
  fiscal_year_id uuid NOT NULL REFERENCES public.fiscal_years(id) ON DELETE RESTRICT,
  funding_source_id uuid NOT NULL REFERENCES public.funding_sources(id) ON DELETE RESTRICT,
  mechanism text NOT NULL CHECK (mechanism IN ('UP/GU', 'TU', 'LS')),
  payment_type text NOT NULL CHECK (payment_type IN ('PEMBAYARAN_BELANJA', 'PENGEMBALIAN_SISA_TU')) DEFAULT 'PEMBAYARAN_BELANJA',
  payment_date date NOT NULL DEFAULT CURRENT_DATE,
  payment_method text NOT NULL CHECK (payment_method IN ('Kas Tunai', 'Transfer Bank', 'LS BUD')) DEFAULT 'Transfer Bank',
  recipient_name text NOT NULL DEFAULT '',
  recipient_identity text NOT NULL DEFAULT '',
  bank_account_target text NOT NULL DEFAULT '',
  reference_number text NOT NULL DEFAULT '',
  gross_amount numeric(18, 2) NOT NULL CHECK (gross_amount > 0),
  tax_amount numeric(18, 2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  net_amount numeric(18, 2) GENERATED ALWAYS AS (gross_amount - tax_amount) STORED,
  tu_purpose text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  status text NOT NULL CHECK (status IN ('TERCATAT', 'BATAL')) DEFAULT 'TERCATAT',
  paid_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (tax_amount <= gross_amount)
);

-- 7. PERLUASAN TABEL DOCUMENTS & STORAGE BUCKET (TAMBAH DOCX & XLSX, VERSIONING, STATUS FASE 4)
ALTER TABLE public.documents
  DROP CONSTRAINT IF EXISTS documents_category_check;
ALTER TABLE public.documents
  ADD CONSTRAINT documents_category_not_empty CHECK (length(trim(category)) > 0);

ALTER TABLE public.documents
  DROP CONSTRAINT IF EXISTS documents_verification_status_check;
ALTER TABLE public.documents
  ADD CONSTRAINT documents_verification_status_check CHECK (
    verification_status IN (
      'MENUNGGU',
      'LENGKAP',
      'TIDAK_SESUAI',
      'PERLU_PERBAIKAN',
      'TERVERIFIKASI',
      'DIKEMBALIKAN'
    )
  );

ALTER TABLE public.documents
  ADD COLUMN IF NOT EXISTS proposal_id uuid REFERENCES public.expense_proposals(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS document_type_id uuid REFERENCES public.master_document_types(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS document_group text NOT NULL DEFAULT 'Dokumen Pembayaran',
  ADD COLUMN IF NOT EXISTS version_number integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS previous_versions jsonb NOT NULL DEFAULT '[]'::jsonb;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'spj-documents',
  'spj-documents',
  false,
  10485760,
  ARRAY[
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ]
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 10485760,
  allowed_mime_types = ARRAY[
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ];

-- Perbarui Storage Select policy agar mencakup dokumen yang terkait pengajuan PPTK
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

-- 8. INDEKS & TRIGGER UPDATED_AT
CREATE INDEX IF NOT EXISTS idx_expense_proposals_fy ON public.expense_proposals(fiscal_year_id);
CREATE INDEX IF NOT EXISTS idx_expense_proposals_sub ON public.expense_proposals(sub_activity_id);
CREATE INDEX IF NOT EXISTS idx_expense_proposals_pptk ON public.expense_proposals(pptk_id);
CREATE INDEX IF NOT EXISTS idx_expense_proposals_status ON public.expense_proposals(status);
CREATE INDEX IF NOT EXISTS idx_proposal_items_proposal ON public.expense_proposal_items(proposal_id);
CREATE INDEX IF NOT EXISTS idx_proposal_logs_proposal ON public.expense_proposal_logs(proposal_id);
CREATE INDEX IF NOT EXISTS idx_tx_payments_tx ON public.transaction_payments(transaction_id);
CREATE INDEX IF NOT EXISTS idx_tx_payments_receipt ON public.transaction_payments(fund_receipt_id);
CREATE INDEX IF NOT EXISTS idx_transactions_proposal ON public.transactions(proposal_id);
CREATE INDEX IF NOT EXISTS idx_documents_proposal ON public.documents(proposal_id);

DROP TRIGGER IF EXISTS trg_master_expense_categories_updated_at ON public.master_expense_categories;
CREATE TRIGGER trg_master_expense_categories_updated_at BEFORE UPDATE ON public.master_expense_categories
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_master_tax_rates_updated_at ON public.master_tax_rates;
CREATE TRIGGER trg_master_tax_rates_updated_at BEFORE UPDATE ON public.master_tax_rates
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_master_document_types_updated_at ON public.master_document_types;
CREATE TRIGGER trg_master_document_types_updated_at BEFORE UPDATE ON public.master_document_types
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_spj_document_checklists_updated_at ON public.spj_document_checklists;
CREATE TRIGGER trg_spj_document_checklists_updated_at BEFORE UPDATE ON public.spj_document_checklists
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_expense_proposals_updated_at ON public.expense_proposals;
CREATE TRIGGER trg_expense_proposals_updated_at BEFORE UPDATE ON public.expense_proposals
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_expense_proposal_items_updated_at ON public.expense_proposal_items;
CREATE TRIGGER trg_expense_proposal_items_updated_at BEFORE UPDATE ON public.expense_proposal_items
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_transaction_payments_updated_at ON public.transaction_payments;
CREATE TRIGGER trg_transaction_payments_updated_at BEFORE UPDATE ON public.transaction_payments
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- 9. TRIGGER INTEGRITAS KEUANGAN & WORKFLOW FASE 4

-- 9A. Recompute total_amount proposal otomatis dari expense_proposal_items
CREATE OR REPLACE FUNCTION public.recompute_proposal_total()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prop_id uuid;
  v_sum numeric(18, 2);
BEGIN
  v_prop_id := COALESCE(NEW.proposal_id, OLD.proposal_id);
  SELECT COALESCE(SUM(subtotal), 0) INTO v_sum
  FROM public.expense_proposal_items
  WHERE proposal_id = v_prop_id;

  UPDATE public.expense_proposals
  SET total_amount = v_sum
  WHERE id = v_prop_id;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_recompute_proposal_total ON public.expense_proposal_items;
CREATE TRIGGER trg_recompute_proposal_total
AFTER INSERT OR UPDATE OR DELETE ON public.expense_proposal_items
FOR EACH ROW EXECUTE FUNCTION public.recompute_proposal_total();

-- 9B. Guard workflow pengajuan belanja (PPTK tidak bisa menyetujui/mengubah pengajuan disetujui)
CREATE OR REPLACE FUNCTION public.guard_proposal_workflow()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_bpp() THEN
    IF OLD.status IN ('DISETUJUI', 'DITOLAK', 'DIBATALKAN') THEN
      RAISE EXCEPTION 'Pengajuan yang telah disetujui, ditolak, atau dibatalkan tidak dapat diubah oleh PPTK.';
    END IF;
    IF NEW.status IN ('DALAM_PEMERIKSAAN', 'DISETUJUI', 'DITOLAK') AND NEW.status IS DISTINCT FROM OLD.status THEN
      RAISE EXCEPTION 'Hanya BPP yang berwenang memeriksa, menyetujui, atau menolak pengajuan.';
    END IF;
    IF OLD.status NOT IN ('DRAFT', 'DIKEMBALIKAN', 'DIAJUKAN') THEN
      RAISE EXCEPTION 'PPTK hanya dapat mengubah pengajuan berstatus DRAFT atau DIKEMBALIKAN.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_proposal_workflow ON public.expense_proposals;
CREATE TRIGGER trg_guard_proposal_workflow
BEFORE UPDATE ON public.expense_proposals
FOR EACH ROW EXECUTE FUNCTION public.guard_proposal_workflow();

-- 9C. Guard transaksi & pencegahan penghapusan permanen transaksi yang sudah dibayar/dipertanggungjawabkan
CREATE OR REPLACE FUNCTION public.guard_transaction_workflow()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.status = 'DIBUKUKAN' AND (
    NEW.gross_amount IS DISTINCT FROM OLD.gross_amount
    OR NEW.tax_amount IS DISTINCT FROM OLD.tax_amount
    OR NEW.mechanism IS DISTINCT FROM OLD.mechanism
  ) THEN
    RAISE EXCEPTION 'Transaksi yang sudah dibukukan tidak boleh diubah nominalnya secara langsung; gunakan mekanisme pembatalan/penyesuaian.';
  END IF;

  IF NOT public.is_bpp() THEN
    IF OLD.payment_status = 'DIBAYAR'
       OR OLD.status IN ('DISETUJUI', 'DIBAYAR', 'DIPERTANGGUNGJAWABKAN', 'DIBUKUKAN', 'DIBATALKAN')
       OR OLD.spj_status IN ('LENGKAP_ADMINISTRASI', 'DITUTUP') THEN
      RAISE EXCEPTION 'Transaksi yang sudah disetujui, dibayar, atau dipertanggungjawabkan tidak dapat diubah oleh PPTK.';
    END IF;

    IF NEW.status IN ('TERVERIFIKASI', 'DISETUJUI', 'DIBAYAR', 'DIPERTANGGUNGJAWABKAN', 'DIBUKUKAN', 'DIBATALKAN')
       AND NEW.status IS DISTINCT FROM OLD.status THEN
      RAISE EXCEPTION 'Hanya BPP yang berwenang memverifikasi, menyetujui, membayar, atau membatalkan transaksi.';
    END IF;

    IF NEW.payment_status IS DISTINCT FROM OLD.payment_status OR NEW.spj_status IS DISTINCT FROM OLD.spj_status THEN
      RAISE EXCEPTION 'Hanya BPP yang berwenang mengubah status pembayaran atau status SPJ transaksi.';
    END IF;

    IF OLD.status NOT IN ('DRAFT', 'DIKEMBALIKAN') THEN
      RAISE EXCEPTION 'PPTK hanya dapat memperbaiki transaksi berstatus DRAFT atau DIKEMBALIKAN.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.prevent_paid_transaction_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.payment_status = 'DIBAYAR'
     OR OLD.status IN ('DIBAYAR', 'DIPERTANGGUNGJAWABKAN', 'DIBUKUKAN') THEN
    RAISE EXCEPTION 'Transaksi yang sudah dibayar atau dipertanggungjawabkan tidak boleh dihapus permanen.';
  END IF;
  IF NOT public.is_bpp() THEN
    RAISE EXCEPTION 'PPTK tidak diizinkan menghapus transaksi.';
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_paid_transaction_delete ON public.transactions;
CREATE TRIGGER trg_prevent_paid_transaction_delete
BEFORE DELETE ON public.transactions
FOR EACH ROW EXECUTE FUNCTION public.prevent_paid_transaction_delete();

-- 9D. Guard dokumen versi baru (PPTK tidak bisa memverifikasi sendiri)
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

-- ============================================================================
-- 10. ATOMIC RPCs (VERIFIKASI PENGAJUAN, PEMBAYARAN UP/GU/TU/LS, SISA TU, VERIFIKASI SPJ)
-- ============================================================================

-- 10A. RPC Verifikasi Pengajuan oleh BPP
CREATE OR REPLACE FUNCTION public.verify_expense_proposal(
  target_proposal_id uuid,
  next_status text,
  checklist_json jsonb DEFAULT NULL,
  note_text text DEFAULT ''
)
RETURNS public.expense_proposals
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prop public.expense_proposals%ROWTYPE;
  v_updated public.expense_proposals%ROWTYPE;
  v_actor_id uuid;
  v_actor_email text;
  v_actor_name text;
  v_actor_role text;
BEGIN
  IF NOT public.is_bpp() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya BPP yang dapat memverifikasi pengajuan belanja.';
  END IF;

  IF next_status NOT IN ('DALAM_PEMERIKSAAN', 'DIKEMBALIKAN', 'DISETUJUI', 'DITOLAK', 'DIBATALKAN') THEN
    RAISE EXCEPTION 'Status verifikasi pengajuan tidak valid: %', next_status;
  END IF;

  IF next_status IN ('DIKEMBALIKAN', 'DITOLAK') AND length(trim(COALESCE(note_text, ''))) = 0 THEN
    RAISE EXCEPTION 'Catatan pemeriksaan wajib diisi saat mengembalikan atau menolak pengajuan.';
  END IF;

  v_actor_id := auth.uid();
  SELECT email, full_name, role INTO v_actor_email, v_actor_name, v_actor_role
  FROM public.profiles
  WHERE id = v_actor_id;

  SELECT * INTO v_prop
  FROM public.expense_proposals
  WHERE id = target_proposal_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pengajuan belanja tidak ditemukan.';
  END IF;

  UPDATE public.expense_proposals
  SET status = next_status,
      verification_checklist = COALESCE(checklist_json, verification_checklist),
      verifier_note = trim(COALESCE(note_text, '')),
      verified_by = v_actor_id,
      verified_at = now()
  WHERE id = target_proposal_id
  RETURNING * INTO v_updated;

  INSERT INTO public.expense_proposal_logs (
    proposal_id, actor_id, actor_name, actor_role, from_status, to_status, checklist_snapshot, note
  )
  VALUES (
    v_prop.id,
    v_actor_id,
    COALESCE(v_actor_name, v_actor_email),
    v_actor_role,
    v_prop.status,
    next_status,
    COALESCE(checklist_json, v_prop.verification_checklist),
    trim(COALESCE(note_text, ''))
  );

  INSERT INTO public.audit_logs (
    actor_id, actor_email, actor_role, module, action, entity_type, entity_id, summary, before_data, after_data
  )
  VALUES (
    v_actor_id,
    v_actor_email,
    v_actor_role,
    'Verifikasi Pengajuan',
    'PROPOSAL_' || next_status,
    'expense_proposals',
    v_prop.id::text,
    format('Memperbarui status pengajuan %s dari %s menjadi %s', v_prop.proposal_number, v_prop.status, next_status),
    jsonb_build_object('status', v_prop.status, 'verifier_note', v_prop.verifier_note),
    jsonb_build_object('status', next_status, 'verifier_note', trim(COALESCE(note_text, '')))
  );

  RETURN v_updated;
END;
$$;

-- 10B. RPC Pencatatan Pembayaran Atomik (UP/GU, TU, dan LS)
CREATE OR REPLACE FUNCTION public.record_transaction_payment(
  target_tx_id uuid,
  target_fund_receipt_id uuid DEFAULT NULL,
  pay_date date DEFAULT CURRENT_DATE,
  pay_method text DEFAULT 'Transfer Bank',
  recipient text DEFAULT '',
  recipient_id_text text DEFAULT '',
  bank_target text DEFAULT '',
  ref_no text DEFAULT '',
  tu_purpose_text text DEFAULT '',
  note_text text DEFAULT ''
)
RETURNS public.transaction_payments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tx public.transactions%ROWTYPE;
  v_receipt public.fund_receipts%ROWTYPE;
  v_payment public.transaction_payments%ROWTYPE;
  v_actor_id uuid;
  v_actor_email text;
  v_actor_role text;
  v_receipt_used numeric(18, 2);
  v_total_bpp_received numeric(18, 2);
  v_total_bpp_paid numeric(18, 2);
  v_payment_number text;
  v_eff_method text;
BEGIN
  IF NOT public.is_bpp() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya BPP yang berwenang mencatat pembayaran.';
  END IF;

  v_actor_id := auth.uid();
  SELECT email, role INTO v_actor_email, v_actor_role
  FROM public.profiles
  WHERE id = v_actor_id;

  SELECT * INTO v_tx
  FROM public.transactions
  WHERE id = target_tx_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transaksi tidak ditemukan.';
  END IF;

  IF v_tx.status = 'DIBATALKAN' THEN
    RAISE EXCEPTION 'Transaksi yang dibatalkan tidak dapat dibayarkan.';
  END IF;

  IF v_tx.payment_status = 'DIBAYAR' THEN
    RAISE EXCEPTION 'Transaksi % sudah tercatat dibayar sebelumnya.', v_tx.tx_number;
  END IF;

  IF v_tx.mechanism = 'LS' THEN
    v_eff_method := 'LS BUD';
    -- Pembayaran LS dilakukan langsung oleh BUD ke pihak ketiga, tidak memakai penerimaan kas/bank BPP
    target_fund_receipt_id := NULL;
  ELSE
    IF pay_method NOT IN ('Kas Tunai', 'Transfer Bank') THEN
      RAISE EXCEPTION 'Metode pembayaran UP/GU atau TU harus Kas Tunai atau Transfer Bank.';
    END IF;
    v_eff_method := pay_method;

    IF target_fund_receipt_id IS NOT NULL THEN
      SELECT * INTO v_receipt
      FROM public.fund_receipts
      WHERE id = target_fund_receipt_id
      FOR UPDATE;

      IF NOT FOUND OR v_receipt.status <> 'TERCATAT' THEN
        RAISE EXCEPTION 'Dokumen penerimaan dana SP2D tidak valid atau sudah dibatalkan.';
      END IF;

      IF v_tx.mechanism = 'TU' AND v_receipt.mechanism <> 'TU' THEN
        RAISE EXCEPTION 'Transaksi mekanisme TU hanya boleh dihubungkan dengan pencairan TU.';
      END IF;

      IF v_tx.mechanism = 'UP/GU' AND v_receipt.mechanism NOT IN ('UP', 'GU') THEN
        RAISE EXCEPTION 'Transaksi mekanisme UP/GU hanya boleh dihubungkan dengan penerimaan UP/GU.';
      END IF;

      SELECT COALESCE(SUM(net_amount), 0) INTO v_receipt_used
      FROM public.transaction_payments
      WHERE fund_receipt_id = target_fund_receipt_id
        AND status = 'TERCATAT';

      IF (v_receipt_used + v_tx.net_amount) > v_receipt.amount THEN
        RAISE EXCEPTION 'Sisa dana pada SP2D % (%) tidak mencukupi untuk pembayaran netto %.',
          v_receipt.sp2d_number, (v_receipt.amount - v_receipt_used), v_tx.net_amount;
      END IF;
    ELSE
      -- Periksa kecukupan posisi dana kas/bank BPP secara keseluruhan untuk tahun anggaran terkait
      SELECT COALESCE(SUM(amount), 0) INTO v_total_bpp_received
      FROM public.fund_receipts
      WHERE fiscal_year_id = v_tx.fiscal_year_id
        AND status = 'TERCATAT';

      SELECT COALESCE(SUM(net_amount), 0) INTO v_total_bpp_paid
      FROM public.transaction_payments
      WHERE fiscal_year_id = v_tx.fiscal_year_id
        AND mechanism <> 'LS'
        AND status = 'TERCATAT';

      IF (v_total_bpp_received - v_total_bpp_paid) < v_tx.net_amount THEN
        RAISE EXCEPTION 'Saldo kas/bank BPP tersedia (%) tidak mencukupi untuk membayar transaksi % (%).',
          (v_total_bpp_received - v_total_bpp_paid), v_tx.tx_number, v_tx.net_amount;
      END IF;
    END IF;
  END IF;

  v_payment_number := format(
    'PAY-%s-%s-%s',
    CASE WHEN v_tx.mechanism = 'LS' THEN 'LS' WHEN v_tx.mechanism = 'TU' THEN 'TU' ELSE 'GU' END,
    to_char(COALESCE(pay_date, CURRENT_DATE), 'YYYYMMDD'),
    upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5))
  );

  INSERT INTO public.transaction_payments (
    payment_number,
    transaction_id,
    fund_receipt_id,
    fiscal_year_id,
    funding_source_id,
    mechanism,
    payment_type,
    payment_date,
    payment_method,
    recipient_name,
    recipient_identity,
    bank_account_target,
    reference_number,
    gross_amount,
    tax_amount,
    tu_purpose,
    notes,
    status,
    paid_by
  )
  VALUES (
    v_payment_number,
    v_tx.id,
    target_fund_receipt_id,
    v_tx.fiscal_year_id,
    v_tx.funding_source_id,
    v_tx.mechanism,
    'PEMBAYARAN_BELANJA',
    COALESCE(pay_date, CURRENT_DATE),
    v_eff_method,
    COALESCE(NULLIF(trim(recipient), ''), v_tx.recipient_name),
    COALESCE(NULLIF(trim(recipient_id_text), ''), v_tx.recipient_identity),
    COALESCE(NULLIF(trim(bank_target), ''), v_tx.destination_account),
    trim(COALESCE(ref_no, '')),
    v_tx.gross_amount,
    v_tx.tax_amount,
    trim(COALESCE(tu_purpose_text, '')),
    trim(COALESCE(note_text, '')),
    'TERCATAT',
    v_actor_id
  )
  RETURNING * INTO v_payment;

  UPDATE public.transactions
  SET payment_status = 'DIBAYAR',
      payment_method = v_eff_method,
      paid_at = now(),
      paid_by = v_actor_id,
      fund_receipt_id = target_fund_receipt_id,
      transfer_reference = CASE WHEN length(trim(COALESCE(ref_no, ''))) > 0 THEN trim(ref_no) ELSE transfer_reference END,
      destination_account = CASE WHEN length(trim(COALESCE(bank_target, ''))) > 0 THEN trim(bank_target) ELSE destination_account END,
      status = CASE
        WHEN status IN ('DRAFT', 'DIAJUKAN', 'TERVERIFIKASI', 'DISETUJUI') THEN 'DIBAYAR'
        ELSE status
      END
  WHERE id = v_tx.id;

  INSERT INTO public.audit_logs (
    actor_id, actor_email, actor_role, module, action, entity_type, entity_id, summary, before_data, after_data
  )
  VALUES (
    v_actor_id,
    v_actor_email,
    v_actor_role,
    'Pembayaran',
    'RECORD_PAYMENT',
    'transaction_payments',
    v_payment.id::text,
    format('Mencatat pembayaran %s (%s) untuk transaksi %s sebesar netto %s', v_payment_number, v_tx.mechanism, v_tx.tx_number, v_tx.net_amount),
    jsonb_build_object('tx_status', v_tx.status, 'payment_status', v_tx.payment_status),
    jsonb_build_object(
      'payment_number', v_payment_number,
      'mechanism', v_tx.mechanism,
      'net_amount', v_tx.net_amount,
      'fund_receipt_id', target_fund_receipt_id,
      'reference_number', trim(COALESCE(ref_no, ''))
    )
  );

  RETURN v_payment;
END;
$$;

-- 10C. RPC Pengembalian Sisa Dana TU ke Rekening Kas Umum Daerah (BUD)
CREATE OR REPLACE FUNCTION public.record_tu_refund(
  target_fund_receipt_id uuid,
  refund_date date,
  refund_amount numeric,
  ref_no text,
  note_text text DEFAULT ''
)
RETURNS public.transaction_payments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_receipt public.fund_receipts%ROWTYPE;
  v_used numeric(18, 2);
  v_payment public.transaction_payments%ROWTYPE;
  v_actor_id uuid;
  v_actor_email text;
  v_actor_role text;
  v_payment_number text;
BEGIN
  IF NOT public.is_bpp() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya BPP yang berwenang mencatat pengembalian sisa TU.';
  END IF;

  IF COALESCE(refund_amount, 0) <= 0 THEN
    RAISE EXCEPTION 'Nominal pengembalian sisa TU harus lebih dari 0.';
  END IF;

  v_actor_id := auth.uid();
  SELECT email, role INTO v_actor_email, v_actor_role
  FROM public.profiles
  WHERE id = v_actor_id;

  SELECT * INTO v_receipt
  FROM public.fund_receipts
  WHERE id = target_fund_receipt_id
  FOR UPDATE;

  IF NOT FOUND OR v_receipt.status <> 'TERCATAT' OR v_receipt.mechanism <> 'TU' THEN
    RAISE EXCEPTION 'Dokumen penerimaan TU aktif tidak ditemukan.';
  END IF;

  SELECT COALESCE(SUM(net_amount), 0) INTO v_used
  FROM public.transaction_payments
  WHERE fund_receipt_id = target_fund_receipt_id
    AND status = 'TERCATAT';

  IF (v_used + refund_amount) > v_receipt.amount THEN
    RAISE EXCEPTION 'Nominal pengembalian (%) melebihi sisa dana TU tersedia (%).',
      refund_amount, (v_receipt.amount - v_used);
  END IF;

  v_payment_number := format(
    'RET-TU-%s-%s',
    to_char(COALESCE(refund_date, CURRENT_DATE), 'YYYYMMDD'),
    upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5))
  );

  INSERT INTO public.transaction_payments (
    payment_number,
    transaction_id,
    fund_receipt_id,
    fiscal_year_id,
    funding_source_id,
    mechanism,
    payment_type,
    payment_date,
    payment_method,
    recipient_name,
    reference_number,
    gross_amount,
    tax_amount,
    tu_purpose,
    notes,
    status,
    paid_by
  )
  VALUES (
    v_payment_number,
    NULL,
    v_receipt.id,
    v_receipt.fiscal_year_id,
    v_receipt.funding_source_id,
    'TU',
    'PENGEMBALIAN_SISA_TU',
    COALESCE(refund_date, CURRENT_DATE),
    'Transfer Bank',
    'Rekening Kas Umum Daerah (BUD)',
    trim(COALESCE(ref_no, '')),
    refund_amount,
    0,
    v_receipt.description,
    trim(COALESCE(note_text, '')),
    'TERCATAT',
    v_actor_id
  )
  RETURNING * INTO v_payment;

  INSERT INTO public.audit_logs (
    actor_id, actor_email, actor_role, module, action, entity_type, entity_id, summary, before_data, after_data
  )
  VALUES (
    v_actor_id,
    v_actor_email,
    v_actor_role,
    'Pembayaran',
    'TU_REFUND',
    'transaction_payments',
    v_payment.id::text,
    format('Mencatat pengembalian sisa TU SP2D %s sebesar %s', v_receipt.sp2d_number, refund_amount),
    jsonb_build_object('tu_remaining_before', v_receipt.amount - v_used),
    jsonb_build_object('payment_number', v_payment_number, 'refund_amount', refund_amount, 'reference_number', trim(COALESCE(ref_no, '')))
  );

  RETURN v_payment;
END;
$$;

-- 10D. RPC Update Status Pertanggungjawaban SPJ Transaksi oleh BPP
CREATE OR REPLACE FUNCTION public.update_transaction_spj_status(
  target_tx_id uuid,
  next_spj_status text,
  note_text text DEFAULT ''
)
RETURNS public.transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tx public.transactions%ROWTYPE;
  v_updated public.transactions%ROWTYPE;
  v_actor_id uuid;
  v_actor_email text;
  v_actor_role text;
BEGIN
  IF NOT public.is_bpp() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya BPP yang berwenang menetapkan status pertanggungjawaban SPJ.';
  END IF;

  IF next_spj_status NOT IN ('BELUM_LENGKAP', 'MENUNGGU_PEMERIKSAAN', 'DALAM_PERBAIKAN', 'LENGKAP_ADMINISTRASI', 'DITUTUP') THEN
    RAISE EXCEPTION 'Status SPJ tidak valid: %', next_spj_status;
  END IF;

  v_actor_id := auth.uid();
  SELECT email, role INTO v_actor_email, v_actor_role
  FROM public.profiles
  WHERE id = v_actor_id;

  SELECT * INTO v_tx
  FROM public.transactions
  WHERE id = target_tx_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transaksi tidak ditemukan.';
  END IF;

  UPDATE public.transactions
  SET spj_status = next_spj_status,
      spj_note = trim(COALESCE(note_text, '')),
      spj_verified_by = v_actor_id,
      spj_verified_at = now(),
      status = CASE
        WHEN next_spj_status IN ('LENGKAP_ADMINISTRASI', 'DITUTUP') AND status = 'DIBAYAR' THEN 'DIPERTANGGUNGJAWABKAN'
        ELSE status
      END
  WHERE id = target_tx_id
  RETURNING * INTO v_updated;

  INSERT INTO public.audit_logs (
    actor_id, actor_email, actor_role, module, action, entity_type, entity_id, summary, before_data, after_data
  )
  VALUES (
    v_actor_id,
    v_actor_email,
    v_actor_role,
    'Verifikasi SPJ',
    'SPJ_' || next_spj_status,
    'transactions',
    v_tx.id::text,
    format('Menetapkan status pertanggungjawaban transaksi %s menjadi %s', v_tx.tx_number, next_spj_status),
    jsonb_build_object('spj_status', v_tx.spj_status, 'spj_note', v_tx.spj_note),
    jsonb_build_object('spj_status', next_spj_status, 'spj_note', trim(COALESCE(note_text, '')))
  );

  RETURN v_updated;
END;
$$;

-- ============================================================================
-- 11. ROW LEVEL SECURITY (RLS) FASE 4
-- ============================================================================
ALTER TABLE public.master_expense_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.master_tax_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.master_document_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.spj_document_checklists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_proposal_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_proposal_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transaction_payments ENABLE ROW LEVEL SECURITY;

-- Master Kategori, Pajak, Jenis Dokumen, Checklist (Baca semua user aktif; Kelola hanya BPP)
DROP POLICY IF EXISTS "master_exp_cat_select" ON public.master_expense_categories;
CREATE POLICY "master_exp_cat_select" ON public.master_expense_categories
FOR SELECT TO authenticated USING (public.is_active_user());

DROP POLICY IF EXISTS "master_exp_cat_bpp_write" ON public.master_expense_categories;
CREATE POLICY "master_exp_cat_bpp_write" ON public.master_expense_categories
FOR ALL TO authenticated USING (public.is_bpp()) WITH CHECK (public.is_bpp());

DROP POLICY IF EXISTS "master_tax_rates_select" ON public.master_tax_rates;
CREATE POLICY "master_tax_rates_select" ON public.master_tax_rates
FOR SELECT TO authenticated USING (public.is_active_user());

DROP POLICY IF EXISTS "master_tax_rates_bpp_write" ON public.master_tax_rates;
CREATE POLICY "master_tax_rates_bpp_write" ON public.master_tax_rates
FOR ALL TO authenticated USING (public.is_bpp()) WITH CHECK (public.is_bpp());

DROP POLICY IF EXISTS "master_doc_types_select" ON public.master_document_types;
CREATE POLICY "master_doc_types_select" ON public.master_document_types
FOR SELECT TO authenticated USING (public.is_active_user());

DROP POLICY IF EXISTS "master_doc_types_bpp_write" ON public.master_document_types;
CREATE POLICY "master_doc_types_bpp_write" ON public.master_document_types
FOR ALL TO authenticated USING (public.is_bpp()) WITH CHECK (public.is_bpp());

DROP POLICY IF EXISTS "spj_checklists_select" ON public.spj_document_checklists;
CREATE POLICY "spj_checklists_select" ON public.spj_document_checklists
FOR SELECT TO authenticated USING (public.is_active_user());

DROP POLICY IF EXISTS "spj_checklists_bpp_write" ON public.spj_document_checklists;
CREATE POLICY "spj_checklists_bpp_write" ON public.spj_document_checklists
FOR ALL TO authenticated USING (public.is_bpp()) WITH CHECK (public.is_bpp());

-- Expense Proposals RLS
DROP POLICY IF EXISTS "expense_proposals_select_scoped" ON public.expense_proposals;
CREATE POLICY "expense_proposals_select_scoped" ON public.expense_proposals
FOR SELECT TO authenticated
USING (
  public.is_bpp()
  OR (
    public.is_active_user()
    AND (pptk_id = auth.uid() OR public.is_assigned_to_sub_activity(sub_activity_id))
  )
);

DROP POLICY IF EXISTS "expense_proposals_insert_scoped" ON public.expense_proposals;
CREATE POLICY "expense_proposals_insert_scoped" ON public.expense_proposals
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

DROP POLICY IF EXISTS "expense_proposals_update_scoped" ON public.expense_proposals;
CREATE POLICY "expense_proposals_update_scoped" ON public.expense_proposals
FOR UPDATE TO authenticated
USING (
  public.is_bpp()
  OR (
    public.is_active_user()
    AND pptk_id = auth.uid()
    AND status IN ('DRAFT', 'DIKEMBALIKAN', 'DIAJUKAN')
  )
)
WITH CHECK (
  public.is_bpp()
  OR (
    public.is_active_user()
    AND pptk_id = auth.uid()
    AND status IN ('DRAFT', 'DIAJUKAN', 'DIBATALKAN')
  )
);

-- Expense Proposal Items RLS
DROP POLICY IF EXISTS "proposal_items_select_scoped" ON public.expense_proposal_items;
CREATE POLICY "proposal_items_select_scoped" ON public.expense_proposal_items
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.expense_proposals ep
    WHERE ep.id = proposal_id
      AND (
        public.is_bpp()
        OR (public.is_active_user() AND (ep.pptk_id = auth.uid() OR public.is_assigned_to_sub_activity(ep.sub_activity_id)))
      )
  )
);

DROP POLICY IF EXISTS "proposal_items_write_scoped" ON public.expense_proposal_items;
CREATE POLICY "proposal_items_write_scoped" ON public.expense_proposal_items
FOR ALL TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.expense_proposals ep
    WHERE ep.id = proposal_id
      AND (
        public.is_bpp()
        OR (public.is_active_user() AND ep.pptk_id = auth.uid() AND ep.status IN ('DRAFT', 'DIKEMBALIKAN'))
      )
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.expense_proposals ep
    WHERE ep.id = proposal_id
      AND (
        public.is_bpp()
        OR (public.is_active_user() AND ep.pptk_id = auth.uid() AND ep.status IN ('DRAFT', 'DIKEMBALIKAN'))
      )
  )
);

-- Expense Proposal Logs RLS (Immutable append-only)
DROP POLICY IF EXISTS "proposal_logs_select_scoped" ON public.expense_proposal_logs;
CREATE POLICY "proposal_logs_select_scoped" ON public.expense_proposal_logs
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.expense_proposals ep
    WHERE ep.id = proposal_id
      AND (
        public.is_bpp()
        OR (public.is_active_user() AND (ep.pptk_id = auth.uid() OR public.is_assigned_to_sub_activity(ep.sub_activity_id)))
      )
  )
);

DROP POLICY IF EXISTS "proposal_logs_insert_scoped" ON public.expense_proposal_logs;
CREATE POLICY "proposal_logs_insert_scoped" ON public.expense_proposal_logs
FOR INSERT TO authenticated
WITH CHECK (
  public.is_bpp()
  OR (public.is_active_user() AND actor_id = auth.uid())
);

-- Transaction Payments RLS (BPP baca & catat semua; PPTK hanya melihat pembayaran atas transaksinya)
DROP POLICY IF EXISTS "tx_payments_select_scoped" ON public.transaction_payments;
CREATE POLICY "tx_payments_select_scoped" ON public.transaction_payments
FOR SELECT TO authenticated
USING (
  public.is_bpp()
  OR (
    public.is_active_user()
    AND transaction_id IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.transactions t
      WHERE t.id = transaction_id AND t.pptk_id = auth.uid()
    )
  )
);

DROP POLICY IF EXISTS "tx_payments_bpp_insert" ON public.transaction_payments;
CREATE POLICY "tx_payments_bpp_insert" ON public.transaction_payments
FOR INSERT TO authenticated
WITH CHECK (public.is_bpp());

DROP POLICY IF EXISTS "tx_payments_bpp_update" ON public.transaction_payments;
CREATE POLICY "tx_payments_bpp_update" ON public.transaction_payments
FOR UPDATE TO authenticated
USING (public.is_bpp())
WITH CHECK (public.is_bpp());

-- ============================================================================
-- 12. REALTIME PUBLICATION FASE 4
-- ============================================================================
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'master_expense_categories',
    'master_tax_rates',
    'master_document_types',
    'spj_document_checklists',
    'expense_proposals',
    'expense_proposal_items',
    'expense_proposal_logs',
    'transaction_payments'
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
