-- ============================================================================
-- SMART BPP - FASE 1: SKEMA DATABASE POSTGRESQL, RLS, TRIGGER & REALTIME
-- Regulasi Acuan: PP No. 12 Tahun 2019 & Permendagri No. 77 Tahun 2020
-- Jalankan seluruh skrip ini di Supabase Dashboard -> SQL Editor
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. TABEL PROFIL PENGGUNA (TERHUBUNG KE SUPABASE AUTH)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL UNIQUE,
  full_name text NOT NULL,
  nip text DEFAULT '',
  role text NOT NULL CHECK (role IN ('BPP', 'PPTK')) DEFAULT 'PPTK',
  bidang text NOT NULL DEFAULT 'Bidang Pelayanan Kesehatan',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. TABEL MASTER TAHUN ANGGARAN
CREATE TABLE IF NOT EXISTS public.fiscal_years (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  year integer NOT NULL UNIQUE CHECK (year >= 2020 AND year <= 2100),
  description text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT false,
  is_locked boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. TABEL MASTER SUMBER DANA APBD
CREATE TABLE IF NOT EXISTS public.funding_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  category text NOT NULL CHECK (category IN ('APBD Murni', 'Transfer Pusat', 'BLUD', 'Lainnya')) DEFAULT 'APBD Murni',
  description text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4. TABEL MASTER PROGRAM
CREATE TABLE IF NOT EXISTS public.programs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fiscal_year_id uuid NOT NULL REFERENCES public.fiscal_years(id) ON DELETE RESTRICT,
  code text NOT NULL,
  name text NOT NULL,
  bidang text NOT NULL DEFAULT 'Bidang Pelayanan Kesehatan',
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (fiscal_year_id, code)
);

-- 5. TABEL MASTER KEGIATAN
CREATE TABLE IF NOT EXISTS public.activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id uuid NOT NULL REFERENCES public.programs(id) ON DELETE RESTRICT,
  code text NOT NULL,
  name text NOT NULL,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (program_id, code)
);

-- 6. TABEL MASTER SUBKEGIATAN & PENUGASAN PPTK
CREATE TABLE IF NOT EXISTS public.sub_activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  activity_id uuid NOT NULL REFERENCES public.activities(id) ON DELETE RESTRICT,
  funding_source_id uuid NOT NULL REFERENCES public.funding_sources(id) ON DELETE RESTRICT,
  pptk_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  code text NOT NULL,
  name text NOT NULL,
  pagu_anggaran numeric(18, 2) NOT NULL DEFAULT 0 CHECK (pagu_anggaran >= 0),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (activity_id, code)
);

-- 7. TABEL AUDIT LOG (IMMUTABLE)
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_email text NOT NULL,
  actor_role text NOT NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text,
  summary text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- INDEKS PERFORMA
CREATE INDEX IF NOT EXISTS idx_programs_fiscal_year ON public.programs(fiscal_year_id);
CREATE INDEX IF NOT EXISTS idx_activities_program ON public.activities(program_id);
CREATE INDEX IF NOT EXISTS idx_sub_activities_activity ON public.sub_activities(activity_id);
CREATE INDEX IF NOT EXISTS idx_sub_activities_pptk ON public.sub_activities(pptk_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON public.audit_logs(created_at DESC);

-- FUNGSI UPDATED_AT OTOMATIS
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_fiscal_years_updated_at ON public.fiscal_years;
CREATE TRIGGER trg_fiscal_years_updated_at BEFORE UPDATE ON public.fiscal_years
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_funding_sources_updated_at ON public.funding_sources;
CREATE TRIGGER trg_funding_sources_updated_at BEFORE UPDATE ON public.funding_sources
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_programs_updated_at ON public.programs;
CREATE TRIGGER trg_programs_updated_at BEFORE UPDATE ON public.programs
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_activities_updated_at ON public.activities;
CREATE TRIGGER trg_activities_updated_at BEFORE UPDATE ON public.activities
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_sub_activities_updated_at ON public.sub_activities;
CREATE TRIGGER trg_sub_activities_updated_at BEFORE UPDATE ON public.sub_activities
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- FUNGSI KEAMANAN ROLE (SECURITY DEFINER)
CREATE OR REPLACE FUNCTION public.is_bpp()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'BPP' AND is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.is_active_user()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND is_active = true
  );
$$;

-- PENCEGAHAN ESKALASI ROLE OLEH NON-BPP
CREATE OR REPLACE FUNCTION public.guard_profile_privilege_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (NEW.role IS DISTINCT FROM OLD.role OR NEW.is_active IS DISTINCT FROM OLD.is_active) THEN
    IF NOT public.is_bpp() THEN
      RAISE EXCEPTION 'Hanya BPP yang berwenang mengubah role atau status aktif pengguna.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_profile_privilege ON public.profiles;
CREATE TRIGGER trg_guard_profile_privilege
BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.guard_profile_privilege_fields();

-- BOOTSTRAP PROFIL OTOMATIS SAAT REGISTRASI SUPABASE AUTH
-- Pengguna pertama yang mendaftar saat belum ada BPP akan otomatis menjadi BPP.
-- Pengguna berikutnya otomatis menjadi PPTK (dapat diubah BPP di Pengaturan).
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  assigned_role text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE role = 'BPP') THEN
    assigned_role := 'BPP';
  ELSE
    assigned_role := 'PPTK';
  END IF;

  INSERT INTO public.profiles (id, email, full_name, nip, role, bidang)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NULLIF(NEW.raw_user_meta_data->>'full_name', ''), split_part(NEW.email, '@', 1)),
    COALESCE(NEW.raw_user_meta_data->>'nip', ''),
    assigned_role,
    COALESCE(NULLIF(NEW.raw_user_meta_data->>'bidang', ''), 'Bidang Pelayanan Kesehatan')
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- FUNGSI ATOMIK AKTIVASI TAHUN ANGGARAN (HANYA 1 TAHUN AKTIF)
CREATE OR REPLACE FUNCTION public.activate_fiscal_year(target_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_bpp() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya BPP yang dapat mengaktifkan tahun anggaran.';
  END IF;

  UPDATE public.fiscal_years SET is_active = false WHERE id <> target_id;
  UPDATE public.fiscal_years SET is_active = true WHERE id = target_id;
END;
$$;

-- ============================================================================
-- ROW LEVEL SECURITY (RLS)
-- ============================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fiscal_years ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.funding_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.programs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sub_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Profiles RLS
DROP POLICY IF EXISTS "profiles_select_active" ON public.profiles;
CREATE POLICY "profiles_select_active" ON public.profiles
FOR SELECT TO authenticated
USING (public.is_active_user() OR id = auth.uid());

DROP POLICY IF EXISTS "profiles_update_self_or_bpp" ON public.profiles;
CREATE POLICY "profiles_update_self_or_bpp" ON public.profiles
FOR UPDATE TO authenticated
USING (id = auth.uid() OR public.is_bpp())
WITH CHECK (id = auth.uid() OR public.is_bpp());

-- Fiscal Years RLS
DROP POLICY IF EXISTS "fiscal_years_select_all" ON public.fiscal_years;
CREATE POLICY "fiscal_years_select_all" ON public.fiscal_years
FOR SELECT TO authenticated
USING (public.is_active_user());

DROP POLICY IF EXISTS "fiscal_years_bpp_insert" ON public.fiscal_years;
CREATE POLICY "fiscal_years_bpp_insert" ON public.fiscal_years
FOR INSERT TO authenticated
WITH CHECK (public.is_bpp());

DROP POLICY IF EXISTS "fiscal_years_bpp_update" ON public.fiscal_years;
CREATE POLICY "fiscal_years_bpp_update" ON public.fiscal_years
FOR UPDATE TO authenticated
USING (public.is_bpp())
WITH CHECK (public.is_bpp());

-- Funding Sources RLS
DROP POLICY IF EXISTS "funding_sources_select_all" ON public.funding_sources;
CREATE POLICY "funding_sources_select_all" ON public.funding_sources
FOR SELECT TO authenticated
USING (public.is_active_user());

DROP POLICY IF EXISTS "funding_sources_bpp_insert" ON public.funding_sources;
CREATE POLICY "funding_sources_bpp_insert" ON public.funding_sources
FOR INSERT TO authenticated
WITH CHECK (public.is_bpp());

DROP POLICY IF EXISTS "funding_sources_bpp_update" ON public.funding_sources;
CREATE POLICY "funding_sources_bpp_update" ON public.funding_sources
FOR UPDATE TO authenticated
USING (public.is_bpp())
WITH CHECK (public.is_bpp());

-- Programs RLS
DROP POLICY IF EXISTS "programs_select_all" ON public.programs;
CREATE POLICY "programs_select_all" ON public.programs
FOR SELECT TO authenticated
USING (public.is_active_user());

DROP POLICY IF EXISTS "programs_bpp_insert" ON public.programs;
CREATE POLICY "programs_bpp_insert" ON public.programs
FOR INSERT TO authenticated
WITH CHECK (public.is_bpp());

DROP POLICY IF EXISTS "programs_bpp_update" ON public.programs;
CREATE POLICY "programs_bpp_update" ON public.programs
FOR UPDATE TO authenticated
USING (public.is_bpp())
WITH CHECK (public.is_bpp());

-- Activities RLS
DROP POLICY IF EXISTS "activities_select_all" ON public.activities;
CREATE POLICY "activities_select_all" ON public.activities
FOR SELECT TO authenticated
USING (public.is_active_user());

DROP POLICY IF EXISTS "activities_bpp_insert" ON public.activities;
CREATE POLICY "activities_bpp_insert" ON public.activities
FOR INSERT TO authenticated
WITH CHECK (public.is_bpp());

DROP POLICY IF EXISTS "activities_bpp_update" ON public.activities;
CREATE POLICY "activities_bpp_update" ON public.activities
FOR UPDATE TO authenticated
USING (public.is_bpp())
WITH CHECK (public.is_bpp());

-- Sub Activities RLS (BPP melihat semua; PPTK hanya subkegiatan yang menjadi tanggung jawabnya)
DROP POLICY IF EXISTS "sub_activities_select_scoped" ON public.sub_activities;
CREATE POLICY "sub_activities_select_scoped" ON public.sub_activities
FOR SELECT TO authenticated
USING (
  public.is_bpp()
  OR (public.is_active_user() AND pptk_id = auth.uid())
);

DROP POLICY IF EXISTS "sub_activities_bpp_insert" ON public.sub_activities;
CREATE POLICY "sub_activities_bpp_insert" ON public.sub_activities
FOR INSERT TO authenticated
WITH CHECK (public.is_bpp());

DROP POLICY IF EXISTS "sub_activities_bpp_update" ON public.sub_activities;
CREATE POLICY "sub_activities_bpp_update" ON public.sub_activities
FOR UPDATE TO authenticated
USING (public.is_bpp())
WITH CHECK (public.is_bpp());

-- Audit Logs RLS (Append-only)
DROP POLICY IF EXISTS "audit_logs_select_scoped" ON public.audit_logs;
CREATE POLICY "audit_logs_select_scoped" ON public.audit_logs
FOR SELECT TO authenticated
USING (public.is_bpp() OR actor_id = auth.uid());

DROP POLICY IF EXISTS "audit_logs_insert_authenticated" ON public.audit_logs;
CREATE POLICY "audit_logs_insert_authenticated" ON public.audit_logs
FOR INSERT TO authenticated
WITH CHECK (public.is_active_user() AND actor_id = auth.uid());

-- ============================================================================
-- SUPABASE REALTIME PUBLICATION
-- ============================================================================
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND tablename = 'profiles'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND tablename = 'fiscal_years'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.fiscal_years;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND tablename = 'funding_sources'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.funding_sources;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND tablename = 'programs'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.programs;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND tablename = 'activities'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.activities;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND tablename = 'sub_activities'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.sub_activities;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND tablename = 'audit_logs'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.audit_logs;
  END IF;
END $$;
