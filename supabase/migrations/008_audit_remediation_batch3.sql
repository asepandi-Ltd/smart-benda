-- ============================================================================
-- SMART BPP - FASE AUDIT REMEDIATION BATCH 3 (INTEGRITAS PEMBUKUAN & REKONSILIASI)
-- Mencakup:
--   C-04: Indeks unik parsial idempotency_key (re-posting setelah koreksi)
--   H-02: Cek kecukupan saldo Bank/Kas & blokir penyetoran pajak LS
--   H-03: Pembalikan jurnal lengkap (periode terbuka sesuai tanggal & reset status)
--   H-04: Isolasi multi-bidang entry_code, RPC koreksi/reopen, & RLS panjar
--   H-05: Penguncian mutasi/hapus data sumber setelah dibukukan
--   H-06: Advisory lock sequence_no & saldo berjalan terpartisi per akun
--   H-07: Batas plafon pertanggungjawaban/pengembalian panjar
-- Jalankan setelah 001 s.d. 007 pada Supabase Dashboard -> SQL Editor.
-- Idempoten: aman dijalankan ulang.
-- ============================================================================

-- ============================================================================
-- 1. C-04: UNIQUE INDEX PARSIAL PADA bookkeeping_posting_batches.idempotency_key
-- Mengizinkan re-posting transaksi/sumber setelah batch sebelumnya berstatus DIKOREKSI.
-- ============================================================================
DO $$
DECLARE
  v_con text;
BEGIN
  FOR v_con IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'bookkeeping_posting_batches'
      AND con.contype = 'u'
      AND pg_get_constraintdef(con.oid) ILIKE '%(idempotency_key)%'
  LOOP
    EXECUTE format('ALTER TABLE public.bookkeeping_posting_batches DROP CONSTRAINT IF EXISTS %I', v_con);
  END LOOP;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_bk_batches_active_idempotency_key
  ON public.bookkeeping_posting_batches(idempotency_key)
  WHERE bookkeeping_status = 'SUDAH_DIBUKUKAN';

-- ============================================================================
-- 2. H-04 & H-06: SCOPING entry_code MULTI-BIDANG, ADVISORY LOCK, & SALDO
-- BERJALAN TERPARTISI PER AKUN BANK / KAS / SRO
-- ============================================================================
DO $$
DECLARE
  v_con text;
BEGIN
  FOR v_con IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'bookkeeping_entries'
      AND con.contype = 'u'
      AND pg_get_constraintdef(con.oid) ILIKE '%(entry_code)%'
  LOOP
    EXECUTE format('ALTER TABLE public.bookkeeping_entries DROP CONSTRAINT IF EXISTS %I', v_con);
  END LOOP;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_bk_entries_fy_bidang_code
  ON public.bookkeeping_entries(fiscal_year_id, bidang, entry_code);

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
  v_acct_id uuid;
  rec RECORD;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND NOT (auth.uid() IS NULL AND session_user = 'postgres')
     AND NOT public.is_bpp_in_bidang(target_bidang) THEN
    RAISE EXCEPTION 'Akses ditolak: hanya BPP aktif pada bidang terkait yang dapat menghitung ulang saldo berjalan.';
  END IF;

  IF target_book_type = 'BANK' THEN
    -- Hitung saldo berjalan terpisah per rekening bank
    FOR v_acct_id IN
      SELECT DISTINCT bank_account_id
      FROM public.bookkeeping_entries
      WHERE fiscal_year_id = target_fy_id
        AND bidang = target_bidang
        AND book_type = 'BANK'
    LOOP
      SELECT COALESCE(opening_balance, 0) INTO v_opening
      FROM public.bank_accounts
      WHERE id = v_acct_id;
      v_running := COALESCE(v_opening, 0);

      FOR rec IN
        SELECT id, receipt_amount, expense_amount
        FROM public.bookkeeping_entries
        WHERE fiscal_year_id = target_fy_id
          AND bidang = target_bidang
          AND book_type = 'BANK'
          AND bank_account_id IS NOT DISTINCT FROM v_acct_id
        ORDER BY entry_date ASC, sequence_no ASC, created_at ASC
      LOOP
        v_running := v_running + rec.receipt_amount - rec.expense_amount;
        UPDATE public.bookkeeping_entries SET running_balance = v_running WHERE id = rec.id;
      END LOOP;
    END LOOP;
    RETURN;
  ELSIF target_book_type = 'KAS_TUNAI' THEN
    -- Hitung saldo berjalan terpisah per kas tunai
    FOR v_acct_id IN
      SELECT DISTINCT cash_account_id
      FROM public.bookkeeping_entries
      WHERE fiscal_year_id = target_fy_id
        AND bidang = target_bidang
        AND book_type = 'KAS_TUNAI'
    LOOP
      SELECT COALESCE(opening_balance, 0) INTO v_opening
      FROM public.cash_accounts
      WHERE id = v_acct_id;
      v_running := COALESCE(v_opening, 0);

      FOR rec IN
        SELECT id, receipt_amount, expense_amount
        FROM public.bookkeeping_entries
        WHERE fiscal_year_id = target_fy_id
          AND bidang = target_bidang
          AND book_type = 'KAS_TUNAI'
          AND cash_account_id IS NOT DISTINCT FROM v_acct_id
        ORDER BY entry_date ASC, sequence_no ASC, created_at ASC
      LOOP
        v_running := v_running + rec.receipt_amount - rec.expense_amount;
        UPDATE public.bookkeeping_entries SET running_balance = v_running WHERE id = rec.id;
      END LOOP;
    END LOOP;
    RETURN;
  ELSIF target_book_type = 'SUB_RINCIAN_OBJEK' THEN
    -- Hitung akumulasi belanja bruto terpisah per sub rincian objek (account_id)
    FOR v_acct_id IN
      SELECT DISTINCT account_id
      FROM public.bookkeeping_entries
      WHERE fiscal_year_id = target_fy_id
        AND bidang = target_bidang
        AND book_type = 'SUB_RINCIAN_OBJEK'
    LOOP
      v_running := 0;
      FOR rec IN
        SELECT id, receipt_amount, expense_amount
        FROM public.bookkeeping_entries
        WHERE fiscal_year_id = target_fy_id
          AND bidang = target_bidang
          AND book_type = 'SUB_RINCIAN_OBJEK'
          AND account_id IS NOT DISTINCT FROM v_acct_id
        ORDER BY entry_date ASC, sequence_no ASC, created_at ASC
      LOOP
        v_running := v_running + rec.expense_amount - rec.receipt_amount;
        UPDATE public.bookkeeping_entries SET running_balance = v_running WHERE id = rec.id;
      END LOOP;
    END LOOP;
    RETURN;
  ELSIF target_book_type = 'BKU' THEN
    SELECT COALESCE(SUM(opening_balance), 0) INTO v_opening
    FROM (
      SELECT opening_balance FROM public.bank_accounts WHERE bidang = target_bidang AND is_active = true AND (fiscal_year_id IS NULL OR fiscal_year_id = target_fy_id)
      UNION ALL
      SELECT opening_balance FROM public.cash_accounts WHERE bidang = target_bidang AND is_active = true AND (fiscal_year_id IS NULL OR fiscal_year_id = target_fy_id)
    ) ob;
  END IF;

  v_running := COALESCE(v_opening, 0);

  FOR rec IN
    SELECT id, receipt_amount, expense_amount
    FROM public.bookkeeping_entries
    WHERE fiscal_year_id = target_fy_id
      AND bidang = target_bidang
      AND book_type = target_book_type
    ORDER BY entry_date ASC, sequence_no ASC, created_at ASC
  LOOP
    IF target_book_type IN ('BKU', 'PAJAK') THEN
      v_running := v_running + rec.receipt_amount - rec.expense_amount;
    ELSE
      -- PANJAR: diberikan + topup - pertanggungjawaban - pengembalian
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
  v_bidang_tag text;
  v_code text;
  v_row public.bookkeeping_entries%ROWTYPE;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND NOT (auth.uid() IS NULL AND session_user = 'postgres')
     AND NOT public.is_bpp_in_bidang(p_bidang) THEN
    RAISE EXCEPTION 'Akses ditolak: hanya BPP aktif pada bidang terkait yang dapat menyisipkan baris pembukuan.';
  END IF;

  -- Advisory lock mencegah tabrakan sequence_no pada posting konkuren
  PERFORM pg_advisory_xact_lock(hashtext(p_fy_id::text || '|' || COALESCE(p_bidang, '') || '|' || p_book_type));

  SELECT COALESCE(MAX(sequence_no), 0) + 1 INTO v_seq
  FROM public.bookkeeping_entries
  WHERE fiscal_year_id = p_fy_id
    AND bidang = p_bidang
    AND book_type = p_book_type;

  v_bidang_tag := upper(substr(md5(COALESCE(p_bidang, '')), 1, 4));
  v_code := format(
    'BK-%s-%s-%s-%s',
    CASE p_book_type
      WHEN 'BKU' THEN 'BKU'
      WHEN 'BANK' THEN 'BNK'
      WHEN 'KAS_TUNAI' THEN 'KAS'
      WHEN 'PAJAK' THEN 'PJK'
      WHEN 'PANJAR' THEN 'PJR'
      ELSE 'SRO'
    END,
    v_bidang_tag,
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

REVOKE EXECUTE ON FUNCTION public.recompute_book_running_balances(uuid, text, text)
  FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.insert_bookkeeping_row(
  uuid, uuid, uuid, text, text, text, text, uuid, text, date, text, text, text, text, text,
  uuid, uuid, uuid, uuid, uuid, uuid, uuid, numeric, numeric, boolean, boolean, uuid, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recompute_book_running_balances(uuid, text, text)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.insert_bookkeeping_row(
  uuid, uuid, uuid, text, text, text, text, uuid, text, date, text, text, text, text, text,
  uuid, uuid, uuid, uuid, uuid, uuid, uuid, numeric, numeric, boolean, boolean, uuid, text
) TO service_role;

-- ============================================================================
-- 3. H-02: CEK SALDO BANK/KAS & BLOKIR PENYETORAN PAJAK LS
-- ============================================================================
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
  v_bal numeric(18, 2);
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
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transaksi sumber pajak tidak ditemukan.';
  END IF;

  IF v_tx.mechanism = 'LS' THEN
    RAISE EXCEPTION 'Pajak transaksi LS (%) dipotong dan disetor langsung oleh BUD, tidak dapat dibukukan sebagai pengeluaran kas/bank BPP.', v_tx.tx_number;
  END IF;

  v_idem := 'POST:TAX_DEPOSIT:' || v_tax.id::text;
  IF EXISTS (
    SELECT 1 FROM public.bookkeeping_posting_batches
    WHERE idempotency_key = v_idem AND bookkeeping_status = 'SUDAH_DIBUKUKAN'
  ) THEN
    RAISE EXCEPTION 'Penyetoran pajak % sudah dibukukan sebelumnya.', v_tax.tax_type;
  END IF;

  IF p_deposit_method = 'Kas Tunai' THEN
    v_cash_id := COALESCE(p_cash_account_id, (SELECT id FROM public.cash_accounts WHERE bidang = v_bidang AND is_active = true ORDER BY is_default DESC LIMIT 1));
    IF v_cash_id IS NULL THEN
      RAISE EXCEPTION 'Akun Kas Tunai aktif belum tersedia untuk bidang %.', v_bidang;
    END IF;
    SELECT COALESCE((SELECT opening_balance FROM public.cash_accounts WHERE id = v_cash_id), 0)
           + COALESCE(SUM(receipt_amount - expense_amount), 0)
    INTO v_bal
    FROM public.bookkeeping_entries
    WHERE fiscal_year_id = v_tx.fiscal_year_id AND bidang = v_bidang AND book_type = 'KAS_TUNAI' AND cash_account_id = v_cash_id;
    IF v_bal < v_tax.tax_amount THEN
      RAISE EXCEPTION 'Saldo Kas Tunai (%) tidak mencukupi untuk menyetor pajak % (%).', v_bal, v_tax.tax_type, v_tax.tax_amount;
    END IF;
  ELSE
    v_bank_id := COALESCE(p_bank_account_id, (SELECT id FROM public.bank_accounts WHERE bidang = v_bidang AND is_active = true ORDER BY is_default DESC LIMIT 1));
    IF v_bank_id IS NULL THEN
      RAISE EXCEPTION 'Rekening Bank aktif belum tersedia untuk bidang %.', v_bidang;
    END IF;
    SELECT COALESCE((SELECT opening_balance FROM public.bank_accounts WHERE id = v_bank_id), 0)
           + COALESCE(SUM(receipt_amount - expense_amount), 0)
    INTO v_bal
    FROM public.bookkeeping_entries
    WHERE fiscal_year_id = v_tx.fiscal_year_id AND bidang = v_bidang AND book_type = 'BANK' AND bank_account_id = v_bank_id;
    IF v_bal < v_tax.tax_amount THEN
      RAISE EXCEPTION 'Saldo Rekening Bank (%) tidak mencukupi untuk menyetor pajak % (%).', v_bal, v_tax.tax_type, v_tax.tax_amount;
    END IF;
  END IF;

  IF v_tax.collection_bookkeeping_status <> 'SUDAH_DIBUKUKAN' THEN
    v_period := public.ensure_open_bookkeeping_period(v_tx.fiscal_year_id, LEAST(COALESCE(v_tax.collected_at, v_tx.tx_date), p_deposited_at), v_bidang);
    v_batch_no := format('BCH-PJK-PGT-%s-%s', to_char(COALESCE(v_tax.collected_at, v_tx.tx_date), 'YYYYMMDD'), upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 4)));
    INSERT INTO public.bookkeeping_posting_batches (
      batch_number, fiscal_year_id, period_id, bidang, source_type, source_id, idempotency_key,
      event_type, posting_date, description, total_receipt, total_expense, posted_by
    )
    VALUES (
      v_batch_no, v_tx.fiscal_year_id, v_period.id, v_bidang, 'TAX_COLLECTION', v_tax.id, 'POST:TAX_COLLECTION:' || v_tax.id::text,
      'PEMUNGUTAN_PAJAK', LEAST(COALESCE(v_tax.collected_at, v_tx.tx_date), p_deposited_at),
      format('Pemungutan %s atas %s', v_tax.tax_type, v_tx.tx_number), v_tax.tax_amount, 0, auth.uid()
    )
    RETURNING * INTO v_batch;

    PERFORM public.insert_bookkeeping_row(
      v_batch.id, v_tx.fiscal_year_id, v_period.id, v_bidang, 'BKU', 'PEMUNGUTAN_PAJAK',
      'TAX_COLLECTION', v_tax.id, v_tx.tx_number, LEAST(COALESCE(v_tax.collected_at, v_tx.tx_date), p_deposited_at),
      COALESCE(NULLIF(v_tax.withholding_number, ''), v_tx.tx_number),
      format('Pungut/Potong %s (%s)', v_tax.tax_type, v_tx.description),
      'Pemungutan Pajak', v_tx.mechanism, v_tx.payment_method,
      v_tx.funding_source_id, v_tx.sub_activity_id, v_tx.account_id, NULL, NULL, v_tax.id, NULL,
      v_tax.tax_amount, 0, false, false
    );
    PERFORM public.insert_bookkeeping_row(
      v_batch.id, v_tx.fiscal_year_id, v_period.id, v_bidang, 'PAJAK', 'PEMUNGUTAN_PAJAK',
      'TAX_COLLECTION', v_tax.id, v_tx.tx_number, LEAST(COALESCE(v_tax.collected_at, v_tx.tx_date), p_deposited_at),
      COALESCE(NULLIF(v_tax.withholding_number, ''), v_tx.tx_number),
      format('Pemungutan %s (%s)', v_tax.tax_type, v_tx.description),
      'Pemungutan Pajak', v_tx.mechanism, v_tx.payment_method,
      v_tx.funding_source_id, v_tx.sub_activity_id, v_tx.account_id, NULL, NULL, v_tax.id, NULL,
      v_tax.tax_amount, 0, false, false
    );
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

  PERFORM public.insert_bookkeeping_row(
    v_batch.id, v_tx.fiscal_year_id, v_period.id, v_bidang, 'BKU', 'PENYETORAN_PAJAK',
    'TAX_DEPOSIT', v_tax.id, v_tx.tx_number, p_deposited_at, trim(p_ntpn),
    format('Penyetoran %s (NTPN: %s) atas %s', v_tax.tax_type, trim(p_ntpn), v_tx.tx_number),
    'Penyetoran Pajak', v_tx.mechanism, p_deposit_method,
    v_tx.funding_source_id, v_tx.sub_activity_id, v_tx.account_id, v_bank_id, v_cash_id, v_tax.id, NULL,
    0, v_tax.tax_amount, false, false
  );

  PERFORM public.insert_bookkeeping_row(
    v_batch.id, v_tx.fiscal_year_id, v_period.id, v_bidang, 'PAJAK', 'PENYETORAN_PAJAK',
    'TAX_DEPOSIT', v_tax.id, v_tx.tx_number, p_deposited_at, trim(p_ntpn),
    format('Setor ke Kas Negara %s (NTPN: %s)', v_tax.tax_type, trim(p_ntpn)),
    'Penyetoran Pajak', v_tx.mechanism, p_deposit_method,
    v_tx.funding_source_id, v_tx.sub_activity_id, v_tx.account_id, v_bank_id, v_cash_id, v_tax.id, NULL,
    0, v_tax.tax_amount, false, false
  );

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
  v_bal numeric(18, 2);
  v_open_bal numeric(18, 2);
  v_new_accounted numeric(18, 2);
  v_new_returned numeric(18, 2);
  v_new_topup numeric(18, 2);
  v_new_adv_status text;
  v_remaining numeric(18, 2);
  v_actor_email text;
  v_actor_role text;
BEGIN
  IF NOT public.is_bpp() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya BPP yang berwenang memverifikasi dan membukukan penyelesaian panjar.';
  END IF;
  IF next_verification_status NOT IN ('DISETUJUI', 'DITOLAK') THEN
    RAISE EXCEPTION 'Status verifikasi panjar harus DISETUJUI atau DITOLAK.';
  END IF;

  SELECT email, role INTO v_actor_email, v_actor_role FROM public.profiles WHERE id = auth.uid();

  SELECT * INTO v_acct FROM public.advance_accountabilities WHERE id = target_acct_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Data pertanggungjawaban/penyelesaian panjar tidak ditemukan.';
  END IF;
  IF v_acct.bookkeeping_posted THEN
    RAISE EXCEPTION 'Penyelesaian panjar ini sudah dibukukan.';
  END IF;

  SELECT * INTO v_adv FROM public.advance_records WHERE id = v_acct.advance_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Data induk panjar tidak ditemukan.';
  END IF;

  v_bidang := v_adv.bidang;
  IF NOT public.is_bpp_in_bidang(v_bidang) THEN
    RAISE EXCEPTION 'Akses ditolak: BPP hanya dapat memproses panjar pada bidangnya sendiri.';
  END IF;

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

  -- Validasi batas sisa panjar untuk pertanggungjawaban maupun pengembalian sisa (H-07)
  IF v_acct.entry_kind IN ('PERTANGGUNGJAWABAN', 'PENGEMBALIAN_SISA') THEN
    v_open_bal := v_adv.given_amount + v_adv.topup_amount - v_adv.accounted_amount - v_adv.returned_amount;
    IF v_acct.amount > v_open_bal THEN
      RAISE EXCEPTION 'Nominal % (%) melebihi sisa panjar berjalan (%).',
        v_acct.entry_kind, v_acct.amount, v_open_bal;
    END IF;
  END IF;

  -- Cek kecukupan saldo Bank/Kas sebelum tambahan pembayaran panjar (H-02)
  IF v_acct.entry_kind = 'TAMBAHAN_PEMBAYARAN' THEN
    v_acct.bank_account_id := CASE WHEN COALESCE(v_acct.payment_method, v_adv.payment_method) = 'Transfer Bank'
      THEN COALESCE(v_acct.bank_account_id, v_adv.bank_account_id, (SELECT id FROM public.bank_accounts WHERE bidang = v_bidang AND is_active = true ORDER BY is_default DESC LIMIT 1))
      ELSE NULL END;
    v_acct.cash_account_id := CASE WHEN COALESCE(v_acct.payment_method, v_adv.payment_method) = 'Kas Tunai'
      THEN COALESCE(v_acct.cash_account_id, v_adv.cash_account_id, (SELECT id FROM public.cash_accounts WHERE bidang = v_bidang AND is_active = true ORDER BY is_default DESC LIMIT 1))
      ELSE NULL END;

    IF COALESCE(v_acct.payment_method, v_adv.payment_method) = 'Kas Tunai' THEN
      SELECT COALESCE((SELECT opening_balance FROM public.cash_accounts WHERE id = v_acct.cash_account_id), 0)
             + COALESCE(SUM(receipt_amount - expense_amount), 0)
      INTO v_bal
      FROM public.bookkeeping_entries
      WHERE fiscal_year_id = v_adv.fiscal_year_id AND bidang = v_bidang AND book_type = 'KAS_TUNAI' AND cash_account_id = v_acct.cash_account_id;
      IF v_bal < v_acct.amount THEN
        RAISE EXCEPTION 'Saldo Kas Tunai (%) tidak mencukupi untuk tambahan pembayaran panjar (%).', v_bal, v_acct.amount;
      END IF;
    ELSE
      SELECT COALESCE((SELECT opening_balance FROM public.bank_accounts WHERE id = v_acct.bank_account_id), 0)
             + COALESCE(SUM(receipt_amount - expense_amount), 0)
      INTO v_bal
      FROM public.bookkeeping_entries
      WHERE fiscal_year_id = v_adv.fiscal_year_id AND bidang = v_bidang AND book_type = 'BANK' AND bank_account_id = v_acct.bank_account_id;
      IF v_bal < v_acct.amount THEN
        RAISE EXCEPTION 'Saldo Rekening Bank (%) tidak mencukupi untuk tambahan pembayaran panjar (%).', v_bal, v_acct.amount;
      END IF;
    END IF;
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
    jsonb_build_object('advance_number', v_adv.advance_number, 'amount', v_acct.amount, 'status', v_new_adv_status)
  );

  RETURN v_acct;
END;
$$;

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
  v_bal numeric(18, 2);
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
  IF v_bank_id IS NULL THEN
    RAISE EXCEPTION 'Rekening Bank aktif belum tersedia untuk bidang %.', v_bidang;
  END IF;

  SELECT COALESCE((SELECT opening_balance FROM public.bank_accounts WHERE id = v_bank_id), 0)
         + COALESCE(SUM(receipt_amount - expense_amount), 0)
  INTO v_bal
  FROM public.bookkeeping_entries
  WHERE fiscal_year_id = v_pay.fiscal_year_id AND bidang = v_bidang AND book_type = 'BANK' AND bank_account_id = v_bank_id;

  IF v_bal < v_pay.gross_amount THEN
    RAISE EXCEPTION 'Saldo Rekening Bank (%) tidak mencukupi untuk pengembalian sisa TU (%).', v_bal, v_pay.gross_amount;
  END IF;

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
    0, v_pay.gross_amount, auth.uid()
  )
  RETURNING * INTO v_batch;

  PERFORM public.insert_bookkeeping_row(
    v_batch.id, v_pay.fiscal_year_id, v_period.id, v_bidang, 'BKU', 'PENGEMBALIAN_SISA_TU',
    'TU_REFUND', v_pay.id, v_pay.payment_number, v_pay.payment_date, COALESCE(NULLIF(v_pay.reference_number, ''), v_pay.payment_number),
    format('Setor Pengembalian Sisa TU (%s) ke RKUD', v_pay.payment_number),
    'Pengembalian Sisa TU', 'TU', v_pay.payment_method,
    v_pay.funding_source_id, NULL, NULL, v_bank_id, NULL, NULL, NULL,
    0, v_pay.gross_amount, false, false
  );

  PERFORM public.insert_bookkeeping_row(
    v_batch.id, v_pay.fiscal_year_id, v_period.id, v_bidang, 'BANK', 'PENGEMBALIAN_SISA_TU',
    'TU_REFUND', v_pay.id, v_pay.payment_number, v_pay.payment_date, COALESCE(NULLIF(v_pay.reference_number, ''), v_pay.payment_number),
    format('Transfer Pengembalian Sisa TU (%s) ke RKUD', v_pay.payment_number),
    'Pengembalian Sisa TU', 'TU', v_pay.payment_method,
    v_pay.funding_source_id, NULL, NULL, v_bank_id, NULL, NULL, NULL,
    0, v_pay.gross_amount, false, false
  );

  RETURN v_batch;
END;
$$;

-- ============================================================================
-- 4. H-03 & H-04: KOREKSI PEMBALIKAN LENGKAP & ISOLASI BIDANG REOPEN PERIODE
-- ============================================================================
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
  v_acct public.advance_accountabilities%ROWTYPE;
  v_adv public.advance_records%ROWTYPE;
  v_new_accounted numeric(18, 2);
  v_new_returned numeric(18, 2);
  v_new_topup numeric(18, 2);
  v_new_adv_status text;
  v_rev_date date;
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

  SELECT email, role INTO v_actor_email, v_actor_role FROM public.profiles WHERE id = auth.uid();

  SELECT * INTO v_orig FROM public.bookkeeping_posting_batches WHERE id = target_batch_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Batch pembukuan sumber tidak ditemukan.';
  END IF;
  IF NOT public.is_bpp_in_bidang(v_orig.bidang) THEN
    RAISE EXCEPTION 'Akses ditolak: BPP hanya dapat mengoreksi pembukuan pada bidangnya sendiri.';
  END IF;
  IF v_orig.bookkeeping_status <> 'SUDAH_DIBUKUKAN' THEN
    RAISE EXCEPTION 'Batch % sudah berstatus % dan tidak dapat dibalik ulang.', v_orig.batch_number, v_orig.bookkeeping_status;
  END IF;

  -- Pastikan periode asal belum ditutup dan periode tanggal pembalikan (CURRENT_DATE) terbuka agar period_id & entry_date konsisten
  PERFORM public.ensure_open_bookkeeping_period(v_orig.fiscal_year_id, v_orig.posting_date, v_orig.bidang);
  v_rev_date := CURRENT_DATE;
  v_period := public.ensure_open_bookkeeping_period(v_orig.fiscal_year_id, v_rev_date, v_orig.bidang);

  v_rev_no := format('REV-%s-%s', to_char(v_rev_date, 'YYYYMMDD'), upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5)));

  INSERT INTO public.bookkeeping_posting_batches (
    batch_number, fiscal_year_id, period_id, bidang, source_type, source_id, idempotency_key,
    event_type, posting_date, description, total_receipt, total_expense,
    bookkeeping_status, reversed_batch_id, correction_reason, posted_by
  )
  VALUES (
    v_rev_no, v_orig.fiscal_year_id, v_period.id, v_orig.bidang, 'CORRECTION_REVERSAL', v_orig.id,
    'REV:' || v_orig.id::text,
    'KOREKSI_PEMBALIKAN', v_rev_date,
    format('[Koreksi Pembalikan %s] %s', v_orig.batch_number, trim(reason_text)),
    v_orig.total_expense, v_orig.total_receipt,
    'SUDAH_DIBUKUKAN', v_orig.id, trim(reason_text), auth.uid()
  )
  RETURNING * INTO v_rev;

  FOR rec IN
    SELECT * FROM public.bookkeeping_entries WHERE batch_id = v_orig.id ORDER BY sequence_no ASC
  LOOP
    PERFORM public.insert_bookkeeping_row(
      v_rev.id, rec.fiscal_year_id, v_period.id, v_orig.bidang, rec.book_type, 'KOREKSI_PEMBALIKAN',
      'CORRECTION_REVERSAL', rec.source_id, rec.source_number, v_rev_date, rec.proof_number,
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

  -- Reset status seluruh tipe tabel sumber terkait agar konsisten & dapat diposting ulang
  IF v_orig.source_type = 'TRANSACTION' AND v_orig.source_id IS NOT NULL THEN
    UPDATE public.transactions
    SET bookkeeping_status = 'DIKOREKSI',
        is_locked_for_bookkeeping = false
    WHERE id = v_orig.source_id;
  ELSIF v_orig.source_type = 'FUND_RECEIPT' AND v_orig.source_id IS NOT NULL THEN
    UPDATE public.fund_receipts
    SET bookkeeping_status = 'DIKOREKSI'
    WHERE id = v_orig.source_id;
  ELSIF v_orig.source_type = 'CASH_SHIFT' AND v_orig.source_id IS NOT NULL THEN
    UPDATE public.cash_transfers
    SET bookkeeping_status = 'DIKOREKSI'
    WHERE id = v_orig.source_id;
  ELSIF v_orig.source_type = 'TAX_COLLECTION' AND v_orig.source_id IS NOT NULL THEN
    UPDATE public.tax_records
    SET collection_bookkeeping_status = 'DIKOREKSI'
    WHERE id = v_orig.source_id;
  ELSIF v_orig.source_type = 'TAX_DEPOSIT' AND v_orig.source_id IS NOT NULL THEN
    UPDATE public.tax_records
    SET deposit_bookkeeping_status = 'DIKOREKSI',
        status = 'BELUM_DISETOR'
    WHERE id = v_orig.source_id;
  ELSIF v_orig.source_type = 'ADVANCE_GIVEN' AND v_orig.source_id IS NOT NULL THEN
    UPDATE public.advance_records
    SET bookkeeping_status = 'DIKOREKSI'
    WHERE id = v_orig.source_id;
  ELSIF v_orig.source_type IN ('ADVANCE_ACCOUNTABILITY', 'ADVANCE_REFUND', 'ADVANCE_TOPUP')
        AND v_orig.source_id IS NOT NULL THEN
    SELECT * INTO v_acct FROM public.advance_accountabilities WHERE id = v_orig.source_id FOR UPDATE;
    IF FOUND THEN
      UPDATE public.advance_accountabilities
      SET bookkeeping_posted = false,
          verification_status = 'MENUNGGU'
      WHERE id = v_acct.id;

      SELECT * INTO v_adv FROM public.advance_records WHERE id = v_acct.advance_id FOR UPDATE;
      IF FOUND THEN
        v_new_accounted := GREATEST(0, v_adv.accounted_amount - CASE WHEN v_acct.entry_kind = 'PERTANGGUNGJAWABAN' THEN v_acct.amount ELSE 0 END);
        v_new_returned := GREATEST(0, v_adv.returned_amount - CASE WHEN v_acct.entry_kind = 'PENGEMBALIAN_SISA' THEN v_acct.amount ELSE 0 END);
        v_new_topup := GREATEST(0, v_adv.topup_amount - CASE WHEN v_acct.entry_kind = 'TAMBAHAN_PEMBAYARAN' THEN v_acct.amount ELSE 0 END);

        IF v_new_accounted = 0 AND v_new_returned = 0 THEN
          v_new_adv_status := 'BELUM_DIPERTANGGUNGJAWABKAN';
        ELSIF (v_adv.given_amount + v_new_topup - v_new_accounted - v_new_returned) <= 0 THEN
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
      END IF;
    END IF;
  END IF;

  INSERT INTO public.audit_logs (actor_id, actor_email, actor_role, module, action, entity_type, entity_id, summary, before_data, after_data)
  VALUES (
    auth.uid(), v_actor_email, v_actor_role, 'Koreksi Pembukuan', 'REVERSE_BATCH', 'bookkeeping_posting_batches', v_orig.id::text,
    format('Membuat jurnal pembalikan %s atas batch %s — Alasan: %s', v_rev.batch_number, v_orig.batch_number, trim(reason_text)),
    jsonb_build_object('batch_number', v_orig.batch_number, 'status', v_orig.bookkeeping_status),
    jsonb_build_object('reversal_batch', v_rev.batch_number, 'reason', trim(reason_text), 'reversal_date', v_rev_date)
  );

  RETURN v_rev;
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

  SELECT * INTO v_period FROM public.bookkeeping_periods WHERE id = target_period_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Periode pembukuan tidak ditemukan.';
  END IF;
  IF NOT public.is_bpp_in_bidang(v_period.bidang) THEN
    RAISE EXCEPTION 'Akses ditolak: BPP hanya dapat membuka kembali periode pada bidangnya sendiri.';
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

  INSERT INTO public.audit_logs (actor_id, actor_email, actor_role, module, action, entity_type, entity_id, summary, after_data)
  VALUES (
    auth.uid(), v_actor_email, v_actor_role, 'Penutupan Buku', 'REOPEN_PERIOD', 'bookkeeping_periods', v_period.id::text,
    format('Membuka kembali periode %s — Alasan: %s', v_period.period_label, trim(reason_text)),
    jsonb_build_object('period_code', v_period.period_code, 'reopen_reason', trim(reason_text))
  );

  RETURN v_period;
END;
$$;

-- RLS advance_accountabilities terisolasi per bidang (H-04)
DROP POLICY IF EXISTS "advance_acct_select_scoped" ON public.advance_accountabilities;
CREATE POLICY "advance_acct_select_scoped" ON public.advance_accountabilities
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.advance_records ar
    WHERE ar.id = advance_id
      AND (
        public.is_bpp_in_bidang(ar.bidang)
        OR (public.is_active_user() AND ar.pptk_id = auth.uid())
      )
  )
);

DROP POLICY IF EXISTS "advance_acct_insert_scoped" ON public.advance_accountabilities;
CREATE POLICY "advance_acct_insert_scoped" ON public.advance_accountabilities
FOR INSERT TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.advance_records ar
    WHERE ar.id = advance_id
      AND (
        public.is_bpp_in_bidang(ar.bidang)
        OR (
          public.is_active_user()
          AND entry_kind = 'PERTANGGUNGJAWABAN'
          AND verification_status = 'MENUNGGU'
          AND ar.pptk_id = auth.uid()
        )
      )
  )
);

DROP POLICY IF EXISTS "advance_acct_bpp_update" ON public.advance_accountabilities;
CREATE POLICY "advance_acct_bpp_update" ON public.advance_accountabilities
FOR UPDATE TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.advance_records ar
    WHERE ar.id = advance_id AND public.is_bpp_in_bidang(ar.bidang)
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.advance_records ar
    WHERE ar.id = advance_id AND public.is_bpp_in_bidang(ar.bidang)
  )
);

-- ============================================================================
-- 5. H-05: PENGUNCIAN DATA SUMBER SETELAH DIBUKUKAN & LARANGAN DELETE
-- ============================================================================

-- 5A. Lock fund_receipts
CREATE OR REPLACE FUNCTION public.guard_posted_fund_receipt()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.bookkeeping_status = 'SUDAH_DIBUKUKAN' THEN
      RAISE EXCEPTION 'Penerimaan SP2D % yang sudah dibukukan tidak boleh dihapus.', OLD.sp2d_number;
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.bookkeeping_status = 'SUDAH_DIBUKUKAN'
     AND NEW.bookkeeping_status IS NOT DISTINCT FROM 'SUDAH_DIBUKUKAN' THEN
    IF NEW.status IS DISTINCT FROM OLD.status
       OR NEW.amount IS DISTINCT FROM OLD.amount
       OR NEW.receipt_date IS DISTINCT FROM OLD.receipt_date
       OR NEW.mechanism IS DISTINCT FROM OLD.mechanism
       OR NEW.funding_source_id IS DISTINCT FROM OLD.funding_source_id THEN
      RAISE EXCEPTION 'Penerimaan SP2D % sudah dibukukan dan terkunci. Lakukan koreksi/pembalikan jurnal terlebih dahulu sebelum mengubah atau membatalkan.', OLD.sp2d_number;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_posted_fund_receipt ON public.fund_receipts;
CREATE TRIGGER trg_guard_posted_fund_receipt
BEFORE UPDATE OR DELETE ON public.fund_receipts
FOR EACH ROW EXECUTE FUNCTION public.guard_posted_fund_receipt();

-- 5B. Perketat guard_transaction_workflow untuk transaksi terkunci/dibukukan
CREATE OR REPLACE FUNCTION public.guard_transaction_workflow()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (OLD.status = 'DIBUKUKAN' OR OLD.is_locked_for_bookkeeping = true OR OLD.bookkeeping_status = 'SUDAH_DIBUKUKAN')
     AND NEW.bookkeeping_status IS DISTINCT FROM 'DIKOREKSI' THEN
    IF NEW.gross_amount IS DISTINCT FROM OLD.gross_amount
       OR NEW.tax_amount IS DISTINCT FROM OLD.tax_amount
       OR NEW.mechanism IS DISTINCT FROM OLD.mechanism
       OR NEW.tx_date IS DISTINCT FROM OLD.tx_date
       OR NEW.sub_activity_id IS DISTINCT FROM OLD.sub_activity_id
       OR NEW.account_id IS DISTINCT FROM OLD.account_id
       OR NEW.funding_source_id IS DISTINCT FROM OLD.funding_source_id
       OR NEW.payment_method IS DISTINCT FROM OLD.payment_method
       OR (NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('DRAFT', 'DIKEMBALIKAN', 'DIBATALKAN')) THEN
      RAISE EXCEPTION 'Transaksi % sudah dibukukan dan terkunci. Lakukan koreksi/pembalikan pembukuan terlebih dahulu sebelum mengubah atribut keuangan atau membatalkan.', OLD.tx_number;
    END IF;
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

-- 5C. Lock transaction_payments setelah dibukukan
CREATE OR REPLACE FUNCTION public.guard_posted_tx_payment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_posted boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM public.bookkeeping_posting_batches b
    WHERE b.bookkeeping_status = 'SUDAH_DIBUKUKAN'
      AND (
        (b.source_type = 'TU_REFUND' AND b.source_id = OLD.id)
        OR (b.source_type = 'TRANSACTION' AND OLD.transaction_id IS NOT NULL AND b.source_id = OLD.transaction_id)
      )
  ) INTO v_is_posted;

  IF TG_OP = 'DELETE' THEN
    IF v_is_posted THEN
      RAISE EXCEPTION 'Pembayaran % yang sudah dibukukan tidak boleh dihapus.', OLD.payment_number;
    END IF;
    RETURN OLD;
  END IF;

  IF v_is_posted AND (
    NEW.gross_amount IS DISTINCT FROM OLD.gross_amount
    OR NEW.tax_amount IS DISTINCT FROM OLD.tax_amount
    OR NEW.payment_date IS DISTINCT FROM OLD.payment_date
    OR NEW.mechanism IS DISTINCT FROM OLD.mechanism
    OR NEW.payment_method IS DISTINCT FROM OLD.payment_method
    OR NEW.fund_receipt_id IS DISTINCT FROM OLD.fund_receipt_id
    OR NEW.status IS DISTINCT FROM OLD.status
  ) THEN
    RAISE EXCEPTION 'Pembayaran % sudah dibukukan dan terkunci. Lakukan pembalikan jurnal terlebih dahulu.', OLD.payment_number;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_posted_tx_payment ON public.transaction_payments;
CREATE TRIGGER trg_guard_posted_tx_payment
BEFORE UPDATE OR DELETE ON public.transaction_payments
FOR EACH ROW EXECUTE FUNCTION public.guard_posted_tx_payment();

-- 5D. Ganti policy FOR ALL pada tabel buku kas agar DELETE tidak diizinkan
DROP POLICY IF EXISTS "bk_periods_bpp_all" ON public.bookkeeping_periods;
CREATE POLICY "bk_periods_bpp_select" ON public.bookkeeping_periods FOR SELECT TO authenticated USING (public.is_bpp_in_bidang(bidang));
CREATE POLICY "bk_periods_bpp_insert" ON public.bookkeeping_periods FOR INSERT TO authenticated WITH CHECK (public.is_bpp_in_bidang(bidang));
CREATE POLICY "bk_periods_bpp_update" ON public.bookkeeping_periods FOR UPDATE TO authenticated USING (public.is_bpp_in_bidang(bidang)) WITH CHECK (public.is_bpp_in_bidang(bidang));

DROP POLICY IF EXISTS "cash_transfers_bpp_all" ON public.cash_transfers;
CREATE POLICY "cash_transfers_bpp_select" ON public.cash_transfers FOR SELECT TO authenticated USING (public.is_bpp_in_bidang(bidang));
CREATE POLICY "cash_transfers_bpp_insert" ON public.cash_transfers FOR INSERT TO authenticated WITH CHECK (public.is_bpp_in_bidang(bidang));
CREATE POLICY "cash_transfers_bpp_update" ON public.cash_transfers FOR UPDATE TO authenticated USING (public.is_bpp_in_bidang(bidang)) WITH CHECK (public.is_bpp_in_bidang(bidang));

DROP POLICY IF EXISTS "advance_records_bpp_write" ON public.advance_records;
CREATE POLICY "advance_records_bpp_insert" ON public.advance_records FOR INSERT TO authenticated WITH CHECK (public.is_bpp_in_bidang(bidang));
CREATE POLICY "advance_records_bpp_update" ON public.advance_records FOR UPDATE TO authenticated USING (public.is_bpp_in_bidang(bidang)) WITH CHECK (public.is_bpp_in_bidang(bidang));
