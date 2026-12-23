-- ============================================================================
-- SMART BPP - FASE AUDIT REMEDIATION BATCH 2 (INTEGRITAS ANGGARAN & PEMBAYARAN)
-- Mencakup:
--   C-03: Pencegahan perkalian ganda pagu saat import DPA (volume x harga satuan)
--   C-05: Perhitungan sisa dana UP/GU/TU & pengembalian sisa TU berbasis BRUTO
--   M-02: Validasi revisi pagu terhadap komitmen/realisasi & alokasi PPTK
--   M-03: Unique index parsial transactions.proposal_id & penguncian RLS log
-- Jalankan setelah 001 s.d. 006 pada Supabase Dashboard -> SQL Editor.
-- Idempoten: aman dijalankan ulang.
-- ============================================================================

-- ============================================================================
-- 1. C-03: PERBAIKAN RPC commit_dpa_import_batch
-- Jika unit_price kosong/tidak konsisten terhadap volume * unit_price = pagu,
-- hitung unit_price = ROUND(pagu / volume, 2); jika pembulatan menyimpang
-- lebih dari Rp 0,05, reset volume = 1 dan unit_price = pagu_amount.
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
  v_eff_volume numeric(18, 2);
  v_eff_unit_price numeric(18, 2);
  v_eff_total numeric(18, 2);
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
    -- Normalisasi aman volume & harga satuan agar tidak terjadi perkalian pagu ganda
    IF COALESCE(v_row.volume, 0) > 0
       AND COALESCE(v_row.unit_price, 0) > 0
       AND ABS((v_row.volume * v_row.unit_price) - v_row.pagu_amount) <= 0.05 THEN
      v_eff_volume := v_row.volume;
      v_eff_unit_price := v_row.unit_price;
    ELSIF COALESCE(v_row.volume, 0) > 0
       AND ABS((v_row.volume * ROUND(v_row.pagu_amount / v_row.volume, 2)) - v_row.pagu_amount) <= 0.05 THEN
      v_eff_volume := v_row.volume;
      v_eff_unit_price := ROUND(v_row.pagu_amount / v_row.volume, 2);
    ELSE
      v_eff_volume := 1;
      v_eff_unit_price := v_row.pagu_amount;
    END IF;
    v_eff_total := v_eff_volume * v_eff_unit_price;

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
        COALESCE((SELECT bidang FROM public.profiles WHERE id = v_actor_id LIMIT 1), 'Bidang Pelayanan Kesehatan'),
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
        v_eff_volume,
        COALESCE(NULLIF(TRIM(v_row.unit), ''), 'Paket'),
        v_eff_unit_price,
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
        IF ABS(COALESCE(v_detail.total_amount, 0) - v_eff_total) > 0.01 THEN
          SELECT COALESCE(MAX(revision_number), 1) + 1 INTO v_rev_num
          FROM public.budget_revisions
          WHERE budget_detail_id = v_detail.id;

          -- Trigger trg_guard_budget_detail_revision_floor memvalidasi agar tidak turun di bawah realisasi/alokasi
          UPDATE public.budget_details
          SET volume = v_eff_volume,
              unit = COALESCE(NULLIF(TRIM(v_row.unit), ''), 'Paket'),
              unit_price = v_eff_unit_price,
              revision_version = v_rev_num,
              last_batch_id = v_batch.id,
              is_active = true
          WHERE id = v_detail.id;

          INSERT INTO public.budget_revisions (
            fiscal_year_id, batch_id, budget_detail_id, sub_activity_id, account_id, funding_source_id,
            revision_number, change_type, previous_pagu, new_pagu, reason,
            before_snapshot, after_snapshot, changed_by, changed_by_name
          )
          VALUES (
            v_batch.fiscal_year_id, v_batch.id, v_detail.id, v_sub_id, v_acc_id, v_fs_id,
            v_rev_num, 'PERUBAHAN_DPA', v_detail.total_amount, v_eff_total,
            COALESCE(NULLIF(TRIM(revision_note), ''), 'Perubahan DPA dari ' || v_batch.file_name),
            jsonb_build_object(
              'volume', v_detail.volume,
              'unit', v_detail.unit,
              'unit_price', v_detail.unit_price,
              'total_amount', v_detail.total_amount,
              'revision_version', v_detail.revision_version
            ),
            jsonb_build_object(
              'volume', v_eff_volume,
              'unit', COALESCE(NULLIF(TRIM(v_row.unit), ''), 'Paket'),
              'unit_price', v_eff_unit_price,
              'total_amount', v_eff_total,
              'revision_version', v_rev_num
            ),
            v_actor_id,
            COALESCE(v_actor_name, v_actor_email)
          );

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
-- 2. M-02: TRIGGER VALIDASI BATAS BAWAH REVISI PAGU ANGGARAN
-- Mencegah revisi atau penonaktifan budget_details menurunkan pagu di bawah:
--   a. Total komitmen/realisasi transaksi yang terkait langsung ke rincian
--   b. Total komitmen/realisasi transaksi aktif pada subkegiatan
--   c. Total alokasi internal PPTK aktif pada subkegiatan
-- ============================================================================

CREATE OR REPLACE FUNCTION public.guard_budget_detail_revision_floor()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new_line_total numeric(18, 2);
  v_old_line_total numeric(18, 2);
  v_other_active_pagu numeric(18, 2);
  v_new_sub_pagu numeric(18, 2);
  v_linked_tx_total numeric(18, 2);
  v_sub_tx_total numeric(18, 2);
  v_sub_alloc_total numeric(18, 2);
BEGIN
  v_new_line_total := CASE WHEN NEW.is_active THEN COALESCE(NEW.volume, 0) * COALESCE(NEW.unit_price, 0) ELSE 0 END;
  v_old_line_total := CASE WHEN OLD.is_active THEN COALESCE(OLD.volume, 0) * COALESCE(OLD.unit_price, 0) ELSE 0 END;

  -- Hanya validasi ketat ketika pagu efektif berkurang
  IF v_new_line_total >= v_old_line_total THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(SUM(gross_amount), 0) INTO v_linked_tx_total
  FROM public.transactions
  WHERE budget_detail_id = NEW.id
    AND status IN ('DIAJUKAN', 'TERVERIFIKASI', 'DISETUJUI', 'DIBAYAR', 'DIPERTANGGUNGJAWABKAN', 'DIBUKUKAN');

  IF v_new_line_total < v_linked_tx_total THEN
    RAISE EXCEPTION 'Revisi pagu rincian (%) tidak boleh lebih kecil dari total komitmen/realisasi transaksi yang terhubung langsung (%).',
      v_new_line_total, v_linked_tx_total;
  END IF;

  SELECT COALESCE(SUM(total_amount), 0) INTO v_other_active_pagu
  FROM public.budget_details
  WHERE sub_activity_id = OLD.sub_activity_id
    AND is_active = true
    AND id <> OLD.id;

  v_new_sub_pagu := v_other_active_pagu + v_new_line_total;

  SELECT COALESCE(SUM(gross_amount), 0) INTO v_sub_tx_total
  FROM public.transactions
  WHERE sub_activity_id = OLD.sub_activity_id
    AND fiscal_year_id = OLD.fiscal_year_id
    AND status IN ('DIAJUKAN', 'TERVERIFIKASI', 'DISETUJUI', 'DIBAYAR', 'DIPERTANGGUNGJAWABKAN', 'DIBUKUKAN');

  IF v_new_sub_pagu < v_sub_tx_total THEN
    RAISE EXCEPTION 'Revisi pagu subkegiatan menjadi (%) tidak boleh lebih kecil dari total komitmen/realisasi transaksi aktif (%).',
      v_new_sub_pagu, v_sub_tx_total;
  END IF;

  SELECT COALESCE(SUM(allocated_amount), 0) INTO v_sub_alloc_total
  FROM public.pptk_budget_allocations
  WHERE sub_activity_id = OLD.sub_activity_id
    AND fiscal_year_id = OLD.fiscal_year_id
    AND is_active = true;

  IF v_new_sub_pagu < v_sub_alloc_total THEN
    RAISE EXCEPTION 'Revisi pagu subkegiatan menjadi (%) tidak boleh lebih kecil dari total alokasi internal PPTK aktif (%).',
      v_new_sub_pagu, v_sub_alloc_total;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_budget_detail_revision_floor ON public.budget_details;
CREATE TRIGGER trg_guard_budget_detail_revision_floor
BEFORE UPDATE OF volume, unit_price, is_active ON public.budget_details
FOR EACH ROW EXECUTE FUNCTION public.guard_budget_detail_revision_floor();

-- ============================================================================
-- 3. C-05: PERBAIKAN RPC PEMBAYARAN & PENGEMBALIAN SISA TU BERBASIS BRUTO
-- Pajak yang dipotong tetap tertahan di kas/bank BPP sampai disetor ke kas
-- negara, sehingga kapasitas dana SP2D UP/GU/TU wajib dikurangi sebesar BRUTO.
-- ============================================================================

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

      -- Gunakan gross_amount (bruto) karena potongan pajak tetap menjadi kewajiban setor dari dana SP2D ini
      SELECT COALESCE(SUM(gross_amount), 0) INTO v_receipt_used
      FROM public.transaction_payments
      WHERE fund_receipt_id = target_fund_receipt_id
        AND status = 'TERCATAT';

      IF (v_receipt_used + v_tx.gross_amount) > v_receipt.amount THEN
        RAISE EXCEPTION 'Sisa dana pada SP2D % (%) tidak mencukupi untuk beban bruto % (netto % + pajak %).',
          v_receipt.sp2d_number,
          (v_receipt.amount - v_receipt_used),
          v_tx.gross_amount,
          v_tx.net_amount,
          v_tx.tax_amount;
      END IF;
    ELSE
      SELECT COALESCE(SUM(amount), 0) INTO v_total_bpp_received
      FROM public.fund_receipts
      WHERE fiscal_year_id = v_tx.fiscal_year_id
        AND status = 'TERCATAT';

      SELECT COALESCE(SUM(gross_amount), 0) INTO v_total_bpp_paid
      FROM public.transaction_payments
      WHERE fiscal_year_id = v_tx.fiscal_year_id
        AND mechanism <> 'LS'
        AND status = 'TERCATAT';

      IF (v_total_bpp_received - v_total_bpp_paid) < v_tx.gross_amount THEN
        RAISE EXCEPTION 'Saldo kas/bank BPP tersedia (%) tidak mencukupi untuk beban bruto transaksi % (%).',
          (v_total_bpp_received - v_total_bpp_paid), v_tx.tx_number, v_tx.gross_amount;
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
    format('Mencatat pembayaran %s (%s) untuk transaksi %s sebesar bruto %s (netto %s)',
      v_payment_number, v_tx.mechanism, v_tx.tx_number, v_tx.gross_amount, v_tx.net_amount),
    jsonb_build_object('tx_status', v_tx.status, 'payment_status', v_tx.payment_status),
    jsonb_build_object(
      'payment_number', v_payment_number,
      'mechanism', v_tx.mechanism,
      'gross_amount', v_tx.gross_amount,
      'tax_amount', v_tx.tax_amount,
      'net_amount', v_tx.net_amount,
      'fund_receipt_id', target_fund_receipt_id,
      'reference_number', trim(COALESCE(ref_no, ''))
    )
  );

  RETURN v_payment;
END;
$$;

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

  -- Gunakan gross_amount (bruto) agar porsi pajak terpotong tidak ikut dikembalikan sebagai sisa TU
  SELECT COALESCE(SUM(gross_amount), 0) INTO v_used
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

-- ============================================================================
-- 4. M-03: UNIQUE INDEX PARSIAL transactions.proposal_id & RLS LOG PENGAJUAN
-- ============================================================================

CREATE UNIQUE INDEX IF NOT EXISTS uq_transactions_active_proposal_id
  ON public.transactions(proposal_id)
  WHERE proposal_id IS NOT NULL AND status <> 'DIBATALKAN';

DROP POLICY IF EXISTS "proposal_logs_insert_scoped" ON public.expense_proposal_logs;
CREATE POLICY "proposal_logs_insert_scoped" ON public.expense_proposal_logs
FOR INSERT TO authenticated
WITH CHECK (
  public.is_bpp()
  OR (
    public.is_active_user()
    AND actor_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.expense_proposals ep
      WHERE ep.id = proposal_id
        AND (
          ep.pptk_id = auth.uid()
          OR public.is_assigned_to_sub_activity(ep.sub_activity_id)
        )
    )
  )
);
