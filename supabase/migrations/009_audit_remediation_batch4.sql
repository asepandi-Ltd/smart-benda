-- ============================================================================
-- SMART BPP — MIGRASI 009: REMEDIASI AUDIT BATCH 4
-- (Skalabilitas Pagination & Summary RPC, Pengajuan Atomik, Validasi Checklist SPJ,
--  Master PPN 12% PMK 131/2024, dan Indeks Performa)
-- ============================================================================

-- ============================================================================
-- 1. INDEKS PERFORMA UNTUK PAGINATION & REKONSILIASI SKALA BESAR (H-09)
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_bk_entries_fy_bidang_book_date
  ON public.bookkeeping_entries (fiscal_year_id, bidang, book_type, entry_date, sequence_no);

CREATE INDEX IF NOT EXISTS idx_transactions_fy_status_date
  ON public.transactions (fiscal_year_id, status, tx_date);

CREATE INDEX IF NOT EXISTS idx_tax_records_status_collected
  ON public.tax_records (status, collected_at);

CREATE INDEX IF NOT EXISTS idx_advance_acct_adv_date_posted
  ON public.advance_accountabilities (advance_id, record_date, bookkeeping_posted);

CREATE INDEX IF NOT EXISTS idx_documents_tx_status
  ON public.documents (transaction_id, verification_status);

-- ============================================================================
-- 2. RPC PAGINATION SERVER-SIDE BUKU PEMBUKUAN BPP (H-09)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_bookkeeping_entries_page(
  p_fiscal_year_id uuid,
  p_book_type text,
  p_date_from date DEFAULT NULL,
  p_date_to date DEFAULT NULL,
  p_funding_source_id uuid DEFAULT NULL,
  p_sub_activity_id uuid DEFAULT NULL,
  p_account_id uuid DEFAULT NULL,
  p_bank_account_id uuid DEFAULT NULL,
  p_cash_account_id uuid DEFAULT NULL,
  p_search text DEFAULT '',
  p_limit integer DEFAULT 50,
  p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_bidang text;
  v_safe_limit integer;
  v_safe_offset integer;
  v_search text;
  v_total_count bigint;
  v_total_receipt numeric(18, 2);
  v_total_expense numeric(18, 2);
  v_items jsonb;
BEGIN
  IF NOT public.is_bpp() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya BPP yang berwenang mengakses halaman buku pembukuan.';
  END IF;

  v_bidang := public.current_user_bidang();
  v_safe_limit := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 500);
  v_safe_offset := GREATEST(COALESCE(p_offset, 0), 0);
  v_search := lower(trim(COALESCE(p_search, '')));

  WITH filtered AS (
    SELECT *
    FROM public.bookkeeping_entries e
    WHERE e.fiscal_year_id = p_fiscal_year_id
      AND e.bidang = v_bidang
      AND e.book_type = p_book_type
      AND (p_date_from IS NULL OR e.entry_date >= p_date_from)
      AND (p_date_to IS NULL OR e.entry_date <= p_date_to)
      AND (p_funding_source_id IS NULL OR e.funding_source_id = p_funding_source_id)
      AND (p_sub_activity_id IS NULL OR e.sub_activity_id = p_sub_activity_id)
      AND (p_account_id IS NULL OR e.account_id = p_account_id)
      AND (p_bank_account_id IS NULL OR e.bank_account_id = p_bank_account_id)
      AND (p_cash_account_id IS NULL OR e.cash_account_id = p_cash_account_id)
      AND (
        v_search = ''
        OR lower(COALESCE(e.entry_code, '')) LIKE '%' || v_search || '%'
        OR lower(COALESCE(e.source_number, '')) LIKE '%' || v_search || '%'
        OR lower(COALESCE(e.proof_number, '')) LIKE '%' || v_search || '%'
        OR lower(COALESCE(e.description, '')) LIKE '%' || v_search || '%'
      )
  ),
  agg AS (
    SELECT
      count(*)::bigint AS total_count,
      COALESCE(sum(receipt_amount), 0)::numeric(18, 2) AS total_receipt,
      COALESCE(sum(expense_amount), 0)::numeric(18, 2) AS total_expense
    FROM filtered
  ),
  paged AS (
    SELECT *
    FROM filtered
    ORDER BY entry_date ASC, sequence_no ASC, created_at ASC
    LIMIT v_safe_limit
    OFFSET v_safe_offset
  )
  SELECT
    agg.total_count,
    agg.total_receipt,
    agg.total_expense,
    COALESCE((SELECT jsonb_agg(to_jsonb(p)) FROM paged p), '[]'::jsonb)
  INTO v_total_count, v_total_receipt, v_total_expense, v_items
  FROM agg;

  RETURN jsonb_build_object(
    'items', COALESCE(v_items, '[]'::jsonb),
    'total_count', COALESCE(v_total_count, 0),
    'total_receipt', COALESCE(v_total_receipt, 0),
    'total_expense', COALESCE(v_total_expense, 0),
    'limit', v_safe_limit,
    'offset', v_safe_offset
  );
END;
$$;

-- ============================================================================
-- 3. RPC RINGKASAN KPI DASHBOARD SERVER-SIDE (H-09)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_workspace_summary_counts(
  p_fiscal_year_id uuid,
  p_funding_source_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_is_bpp boolean;
  v_uid uuid;
  v_bidang text;
  v_total_pagu numeric(18, 2) := 0;
  v_real_up_gu numeric(18, 2) := 0;
  v_real_tu numeric(18, 2) := 0;
  v_real_ls numeric(18, 2) := 0;
  v_funds_received numeric(18, 2) := 0;
  v_unremitted_tax_non_ls numeric(18, 2) := 0;
  v_open_advance numeric(18, 2) := 0;
  v_pending_spj_docs bigint := 0;
  v_tx_count bigint := 0;
  v_entry_count bigint := 0;
BEGIN
  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Akses ditolak: pengguna tidak aktif.';
  END IF;

  v_is_bpp := public.is_bpp();
  v_uid := auth.uid();
  v_bidang := public.current_user_bidang();

  SELECT COALESCE(sum(s.pagu_anggaran), 0)
  INTO v_total_pagu
  FROM public.sub_activities s
  JOIN public.activities a ON a.id = s.activity_id
  JOIN public.programs p ON p.id = a.program_id
  WHERE p.fiscal_year_id = p_fiscal_year_id
    AND s.is_active = true
    AND (p_funding_source_id IS NULL OR s.funding_source_id = p_funding_source_id)
    AND (v_is_bpp OR public.is_assigned_to_sub_activity(s.id));

  SELECT
    count(*)::bigint,
    COALESCE(sum(CASE WHEN t.mechanism = 'UP/GU' THEN t.gross_amount ELSE 0 END), 0),
    COALESCE(sum(CASE WHEN t.mechanism = 'TU' THEN t.gross_amount ELSE 0 END), 0),
    COALESCE(sum(CASE WHEN t.mechanism = 'LS' THEN t.gross_amount ELSE 0 END), 0)
  INTO v_tx_count, v_real_up_gu, v_real_tu, v_real_ls
  FROM public.transactions t
  WHERE t.fiscal_year_id = p_fiscal_year_id
    AND t.status IN ('DIBAYAR', 'DIPERTANGGUNGJAWABKAN', 'DIBUKUKAN')
    AND (p_funding_source_id IS NULL OR t.funding_source_id = p_funding_source_id)
    AND (v_is_bpp OR t.pptk_id = v_uid OR public.is_assigned_to_sub_activity(t.sub_activity_id));

  IF v_is_bpp THEN
    SELECT COALESCE(sum(r.amount), 0)
    INTO v_funds_received
    FROM public.fund_receipts r
    WHERE r.fiscal_year_id = p_fiscal_year_id
      AND r.status = 'TERCATAT'
      AND (p_funding_source_id IS NULL OR r.funding_source_id = p_funding_source_id);

    SELECT count(*)::bigint
    INTO v_entry_count
    FROM public.bookkeeping_entries e
    WHERE e.fiscal_year_id = p_fiscal_year_id
      AND e.bidang = v_bidang
      AND (p_funding_source_id IS NULL OR e.funding_source_id = p_funding_source_id);
  END IF;

  SELECT COALESCE(sum(tr.tax_amount), 0)
  INTO v_unremitted_tax_non_ls
  FROM public.tax_records tr
  JOIN public.transactions t ON t.id = tr.transaction_id
  WHERE t.fiscal_year_id = p_fiscal_year_id
    AND t.status <> 'DIBATALKAN'
    AND t.mechanism <> 'LS'
    AND tr.status = 'BELUM_DISETOR'
    AND (p_funding_source_id IS NULL OR t.funding_source_id = p_funding_source_id)
    AND (v_is_bpp OR t.pptk_id = v_uid OR public.is_assigned_to_sub_activity(t.sub_activity_id));

  SELECT COALESCE(sum(GREATEST(0, ar.given_amount + ar.topup_amount - ar.accounted_amount - ar.returned_amount)), 0)
  INTO v_open_advance
  FROM public.advance_records ar
  WHERE ar.fiscal_year_id = p_fiscal_year_id
    AND (p_funding_source_id IS NULL OR ar.funding_source_id = p_funding_source_id)
    AND (v_is_bpp OR ar.pptk_id = v_uid);

  SELECT count(*)::bigint
  INTO v_pending_spj_docs
  FROM public.documents d
  LEFT JOIN public.transactions t ON t.id = d.transaction_id
  LEFT JOIN public.expense_proposals ep ON ep.id = d.proposal_id
  WHERE d.verification_status NOT IN ('TERVERIFIKASI', 'LENGKAP')
    AND (
      (t.id IS NOT NULL AND t.fiscal_year_id = p_fiscal_year_id AND (p_funding_source_id IS NULL OR t.funding_source_id = p_funding_source_id))
      OR (ep.id IS NOT NULL AND ep.fiscal_year_id = p_fiscal_year_id AND (p_funding_source_id IS NULL OR ep.funding_source_id = p_funding_source_id))
    )
    AND (v_is_bpp OR public.is_assigned_to_sub_activity(d.sub_activity_id));

  RETURN jsonb_build_object(
    'total_pagu', v_total_pagu,
    'realisasi_up_gu', v_real_up_gu,
    'realisasi_tu', v_real_tu,
    'realisasi_ls', v_real_ls,
    'total_funds_received', v_funds_received,
    'unremitted_tax_non_ls', v_unremitted_tax_non_ls,
    'open_advance_balance', v_open_advance,
    'pending_spj_docs', v_pending_spj_docs,
    'tx_count', v_tx_count,
    'entry_count', v_entry_count
  );
END;
$$;

-- ============================================================================
-- 4. RPC ATOMIK SIMPAN/PERBARUI PENGAJUAN BELANJA & RINCIAN ITEM (M-05)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.save_expense_proposal_atomic(
  p_proposal_id uuid DEFAULT NULL,
  p_payload jsonb DEFAULT '{}'::jsonb,
  p_items jsonb DEFAULT '[]'::jsonb
)
RETURNS public.expense_proposals
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id uuid;
  v_actor_name text;
  v_actor_email text;
  v_actor_role text;
  v_is_bpp boolean;
  v_existing public.expense_proposals%ROWTYPE;
  v_saved public.expense_proposals%ROWTYPE;
  v_sub_activity_id uuid;
  v_status text;
  v_mechanism text;
  v_proposal_no text;
  v_total_amount numeric(18, 2) := 0;
  v_valid_count integer := 0;
  v_item jsonb;
  v_line_no integer := 0;
BEGIN
  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Akses ditolak: pengguna tidak aktif.';
  END IF;

  v_actor_id := auth.uid();
  v_is_bpp := public.is_bpp();
  SELECT full_name, email, role
  INTO v_actor_name, v_actor_email, v_actor_role
  FROM public.profiles
  WHERE id = v_actor_id;

  IF jsonb_typeof(COALESCE(p_items, '[]'::jsonb)) <> 'array' OR jsonb_array_length(COALESCE(p_items, '[]'::jsonb)) = 0 THEN
    RAISE EXCEPTION 'Minimal satu rincian kebutuhan belanja yang valid wajib diisi.';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    IF length(trim(COALESCE(v_item->>'item_name', ''))) > 0
       AND COALESCE((v_item->>'volume')::numeric, 0) > 0
       AND COALESCE((v_item->>'unit_price')::numeric, -1) >= 0 THEN
      v_valid_count := v_valid_count + 1;
      v_total_amount := v_total_amount
        + ROUND(COALESCE((v_item->>'volume')::numeric, 0) * COALESCE((v_item->>'unit_price')::numeric, 0), 2);
    END IF;
  END LOOP;

  IF v_valid_count = 0 THEN
    RAISE EXCEPTION 'Minimal satu rincian kebutuhan belanja dengan nama dan volume > 0 wajib diisi.';
  END IF;

  v_sub_activity_id := (p_payload->>'sub_activity_id')::uuid;
  v_status := COALESCE(NULLIF(trim(p_payload->>'status'), ''), 'DRAFT');
  v_mechanism := COALESCE(NULLIF(trim(p_payload->>'proposed_mechanism'), ''), 'UP/GU');

  IF v_status NOT IN ('DRAFT', 'DIAJUKAN') THEN
    RAISE EXCEPTION 'Status simpan pengajuan hanya dapat berupa DRAFT atau DIAJUKAN.';
  END IF;
  IF v_mechanism NOT IN ('UP/GU', 'TU', 'LS') THEN
    RAISE EXCEPTION 'Mekanisme pengajuan tidak valid: %', v_mechanism;
  END IF;

  IF NOT v_is_bpp AND NOT public.is_assigned_to_sub_activity(v_sub_activity_id) THEN
    RAISE EXCEPTION 'Akses ditolak: PPTK hanya dapat mengajukan belanja pada subkegiatan yang ditugaskan.';
  END IF;

  IF p_proposal_id IS NULL THEN
    v_proposal_no := COALESCE(
      NULLIF(trim(p_payload->>'proposal_number'), ''),
      format(
        'AJU-%s-%s-%s',
        CASE WHEN v_mechanism = 'LS' THEN 'LS' WHEN v_mechanism = 'TU' THEN 'TU' ELSE 'GU' END,
        to_char(CURRENT_DATE, 'YYYYMMDD'),
        upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 4))
      )
    );

    INSERT INTO public.expense_proposals (
      proposal_number, proposal_date, needed_date, fiscal_year_id, funding_source_id,
      program_id, activity_id, sub_activity_id, account_id, budget_detail_id, pptk_id,
      title, proposed_mechanism, pptk_notes, total_amount, status, created_by
    )
    VALUES (
      v_proposal_no,
      COALESCE((p_payload->>'proposal_date')::date, CURRENT_DATE),
      NULLIF(trim(COALESCE(p_payload->>'needed_date', '')), '')::date,
      (p_payload->>'fiscal_year_id')::uuid,
      (p_payload->>'funding_source_id')::uuid,
      NULLIF(trim(COALESCE(p_payload->>'program_id', '')), '')::uuid,
      NULLIF(trim(COALESCE(p_payload->>'activity_id', '')), '')::uuid,
      v_sub_activity_id,
      (p_payload->>'account_id')::uuid,
      NULLIF(trim(COALESCE(p_payload->>'budget_detail_id', '')), '')::uuid,
      COALESCE(NULLIF(trim(COALESCE(p_payload->>'pptk_id', '')), '')::uuid, v_actor_id),
      trim(p_payload->>'title'),
      v_mechanism,
      trim(COALESCE(p_payload->>'pptk_notes', '')),
      v_total_amount,
      v_status,
      v_actor_id
    )
    RETURNING * INTO v_saved;
  ELSE
    SELECT * INTO v_existing
    FROM public.expense_proposals
    WHERE id = p_proposal_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Pengajuan belanja tidak ditemukan.';
    END IF;

    IF NOT v_is_bpp AND v_existing.pptk_id <> v_actor_id AND v_existing.created_by <> v_actor_id THEN
      RAISE EXCEPTION 'Akses ditolak: Anda tidak berwenang mengubah pengajuan ini.';
    END IF;

    IF v_existing.status NOT IN ('DRAFT', 'DIKEMBALIKAN') THEN
      RAISE EXCEPTION 'Pengajuan berstatus % tidak dapat diubah.', v_existing.status;
    END IF;

    UPDATE public.expense_proposals
    SET proposal_date = COALESCE((p_payload->>'proposal_date')::date, proposal_date),
        needed_date = NULLIF(trim(COALESCE(p_payload->>'needed_date', '')), '')::date,
        fiscal_year_id = (p_payload->>'fiscal_year_id')::uuid,
        funding_source_id = (p_payload->>'funding_source_id')::uuid,
        program_id = NULLIF(trim(COALESCE(p_payload->>'program_id', '')), '')::uuid,
        activity_id = NULLIF(trim(COALESCE(p_payload->>'activity_id', '')), '')::uuid,
        sub_activity_id = v_sub_activity_id,
        account_id = (p_payload->>'account_id')::uuid,
        budget_detail_id = NULLIF(trim(COALESCE(p_payload->>'budget_detail_id', '')), '')::uuid,
        title = trim(p_payload->>'title'),
        proposed_mechanism = v_mechanism,
        pptk_notes = trim(COALESCE(p_payload->>'pptk_notes', '')),
        total_amount = v_total_amount,
        status = v_status
    WHERE id = p_proposal_id
    RETURNING * INTO v_saved;

    DELETE FROM public.expense_proposal_items WHERE proposal_id = p_proposal_id;
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    IF length(trim(COALESCE(v_item->>'item_name', ''))) > 0
       AND COALESCE((v_item->>'volume')::numeric, 0) > 0
       AND COALESCE((v_item->>'unit_price')::numeric, -1) >= 0 THEN
      v_line_no := v_line_no + 1;
      INSERT INTO public.expense_proposal_items (
        proposal_id, line_no, item_name, volume, unit, unit_price, notes
      )
      VALUES (
        v_saved.id,
        v_line_no,
        trim(v_item->>'item_name'),
        (v_item->>'volume')::numeric,
        COALESCE(NULLIF(trim(COALESCE(v_item->>'unit', '')), ''), 'Paket'),
        (v_item->>'unit_price')::numeric,
        trim(COALESCE(v_item->>'notes', ''))
      );
    END IF;
  END LOOP;

  INSERT INTO public.expense_proposal_logs (
    proposal_id, actor_id, actor_name, actor_role, from_status, to_status, note
  )
  VALUES (
    v_saved.id,
    v_actor_id,
    COALESCE(v_actor_name, ''),
    COALESCE(v_actor_role, ''),
    CASE WHEN p_proposal_id IS NULL THEN '' ELSE v_existing.status END,
    v_saved.status,
    CASE
      WHEN p_proposal_id IS NULL AND v_saved.status = 'DIAJUKAN' THEN 'Pengajuan dikirim ke BPP'
      WHEN p_proposal_id IS NULL THEN 'Disimpan sebagai Draft'
      WHEN v_existing.status = 'DIKEMBALIKAN' THEN 'Pengajuan diperbaiki PPTK dan diajukan kembali'
      ELSE 'Memperbarui rincian pengajuan belanja'
    END
  );

  INSERT INTO public.audit_logs (
    actor_id, actor_email, actor_role, module, action, entity_type, entity_id, summary, before_data, after_data
  )
  VALUES (
    v_actor_id,
    COALESCE(v_actor_email, ''),
    COALESCE(v_actor_role, ''),
    'Pengajuan Belanja',
    CASE WHEN p_proposal_id IS NULL THEN 'CREATE_PROPOSAL' ELSE 'UPDATE_PROPOSAL' END,
    'expense_proposals',
    v_saved.id::text,
    format('%s pengajuan belanja %s (%s) senilai %s',
      CASE WHEN p_proposal_id IS NULL THEN 'Membuat' ELSE 'Memperbarui' END,
      v_saved.proposal_number, v_saved.status, v_total_amount),
    CASE WHEN p_proposal_id IS NULL THEN NULL ELSE jsonb_build_object('status', v_existing.status, 'total_amount', v_existing.total_amount) END,
    jsonb_build_object('proposal_number', v_saved.proposal_number, 'status', v_saved.status, 'total_amount', v_total_amount)
  );

  RETURN v_saved;
END;
$$;

-- ============================================================================
-- 5. VALIDASI CHECKLIST DOKUMEN WAJIB SAAT MENETAPKAN STATUS SPJ (M-08)
-- ============================================================================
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
  v_missing_docs text[];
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

  IF next_spj_status IN ('LENGKAP_ADMINISTRASI', 'DITUTUP') THEN
    SELECT array_agg(dt.name ORDER BY dt.name)
    INTO v_missing_docs
    FROM public.spj_document_checklists chk
    JOIN public.master_document_types dt ON dt.id = chk.document_type_id
    WHERE chk.is_active = true
      AND chk.is_required = true
      AND chk.expense_category = v_tx.expense_type
      AND chk.mechanism IN ('ALL', v_tx.mechanism)
      AND NOT EXISTS (
        SELECT 1
        FROM public.documents d
        WHERE d.transaction_id = v_tx.id
          AND (d.document_type_id = chk.document_type_id OR lower(d.category) = lower(dt.name))
          AND d.verification_status IN ('TERVERIFIKASI', 'LENGKAP')
      );

    IF v_missing_docs IS NOT NULL AND array_length(v_missing_docs, 1) > 0 THEN
      RAISE EXCEPTION 'SPJ transaksi % belum dapat ditetapkan % karena dokumen wajib belum terverifikasi: %.',
        v_tx.tx_number, next_spj_status, array_to_string(v_missing_docs, ', ');
    END IF;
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
-- 6. SEED TARIF PPN 12% DPP NILAI LAIN 11/12 SESUAI PMK 131/2024 (M-07)
-- ============================================================================
INSERT INTO public.master_tax_rates (
  code, name, tax_type, rate_percent, dpp_formula, default_expense_category, description
)
VALUES (
  'PPN_12_PMK131',
  'PPN 12% — DPP Nilai Lain 11/12 (PMK 131/2024)',
  'PPN',
  12,
  'DPP_PPN_11_12',
  'Belanja Modal',
  'Tarif PPN 12% atas DPP Nilai Lain 11/12 dari harga jual (efektif 11% non-barang mewah sesuai PMK 131/2024)'
)
ON CONFLICT (code) DO NOTHING;

-- Hak eksekusi RPC hanya untuk authenticated (masing-masing RPC memverifikasi peran internal)
REVOKE EXECUTE ON FUNCTION public.get_bookkeeping_entries_page(uuid, text, date, date, uuid, uuid, uuid, uuid, uuid, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_bookkeeping_entries_page(uuid, text, date, date, uuid, uuid, uuid, uuid, uuid, text, integer, integer) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.get_workspace_summary_counts(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_workspace_summary_counts(uuid, uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.save_expense_proposal_atomic(uuid, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_expense_proposal_atomic(uuid, jsonb, jsonb) TO authenticated;
