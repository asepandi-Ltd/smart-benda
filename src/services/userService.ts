import { createEphemeralAuthClient, supabase } from '../lib/supabase.ts';
import type { Profile, UserAssignment, UserRole } from '../types/smartbpp.ts';
import { recordAuditTrail } from './auditService.ts';

function assertClient() {
  if (!supabase) {
    throw new Error('Koneksi Supabase belum dikonfigurasi.');
  }
  return supabase;
}

export async function fetchProfiles(): Promise<Profile[]> {
  const client = assertClient();
  const { data, error } = await client
    .from('profiles')
    .select('*')
    .order('full_name', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as Profile[];
}

async function syncSubActivityPptk(
  client: NonNullable<typeof supabase>,
  subActivityId: string,
  revokedUserId: string,
): Promise<void> {
  const { data: replacementRows } = await client
    .from('user_assignments')
    .select('user_id')
    .eq('sub_activity_id', subActivityId)
    .eq('is_active', true)
    .neq('user_id', revokedUserId)
    .order('created_at', { ascending: true })
    .limit(1);

  const replacementId =
    replacementRows && replacementRows.length > 0 ? replacementRows[0].user_id : null;

  await client
    .from('sub_activities')
    .update({ pptk_id: replacementId })
    .eq('id', subActivityId)
    .eq('pptk_id', revokedUserId);
}

export interface CreateUserAccountResult {
  userId: string | null;
  needsEmailConfirmation: boolean;
  warning: string | null;
}

export async function createUserAccountByBpp(
  actor: Profile,
  payload: {
    email: string;
    password: string;
    full_name: string;
    nip: string;
    role: UserRole;
    bidang: string;
    is_active: boolean;
  },
): Promise<CreateUserAccountResult> {
  if (actor.role !== 'BPP') {
    throw new Error('Hanya BPP yang berwenang menambahkan akun pengguna baru.');
  }
  const client = assertClient();
  const ephemeral = createEphemeralAuthClient();
  if (!ephemeral) {
    throw new Error('Koneksi Supabase belum dikonfigurasi.');
  }

  const email = payload.email.trim().toLowerCase();
  const fullName = payload.full_name.trim();
  const bidang = payload.bidang.trim();
  const nip = payload.nip.trim();

  if (!fullName || !email || !bidang) {
    throw new Error('Nama lengkap, email login, dan bidang wajib diisi.');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Format email login tidak valid.');
  }
  if (payload.password.length < 6) {
    throw new Error('Kata sandi awal minimal 6 karakter.');
  }

  const { data, error } = await ephemeral.auth.signUp({
    email,
    password: payload.password,
    options: {
      data: {
        full_name: fullName,
        nip,
        bidang,
      },
    },
  });

  if (error) {
    throw new Error(error.message);
  }

  const createdUserId = data.user?.id ?? null;
  const needsEmailConfirmation = Boolean(data.user && !data.session);
  let warning: string | null = null;

  if (createdUserId) {
    // Sinkronkan profil & role menggunakan sesi BPP aktif agar trigger default PPTK dapat diperbarui sesuai pilihan BPP
    const { error: updateErr } = await client
      .from('profiles')
      .update({
        full_name: fullName,
        nip,
        bidang,
        role: payload.role,
        is_active: payload.is_active,
      })
      .eq('id', createdUserId);

    if (updateErr) {
      warning =
        'Akun Auth berhasil dibuat, tetapi pembaruan role/status profil belum diterapkan otomatis. Periksa tab Manajemen Pengguna setelah konfirmasi email.';
    } else if (needsEmailConfirmation) {
      warning =
        'Akun berhasil dibuat. Pengguna perlu mengonfirmasi email sebelum dapat masuk ke aplikasi.';
    }
  } else {
    warning =
      'Pendaftaran diterima oleh Supabase Auth. Periksa apakah email sudah terdaftar sebelumnya.';
  }

  await recordAuditTrail({
    actor,
    module: 'Manajemen Pengguna',
    action: 'CREATE_USER',
    entityType: 'profiles',
    entityId: createdUserId,
    summary: `Menambahkan akun login ${fullName} (${email}, ${payload.role}, ${
      payload.is_active ? 'Aktif' : 'Nonaktif'
    })`,
    beforeData: null,
    afterData: {
      email,
      full_name: fullName,
      nip,
      role: payload.role,
      bidang,
      is_active: payload.is_active,
    },
  });

  return { userId: createdUserId, needsEmailConfirmation, warning };
}

export async function updateUserByBpp(
  actor: Profile,
  target: Profile,
  payload: { role: UserRole; bidang: string; is_active: boolean; full_name: string; nip: string },
): Promise<Profile> {
  const client = assertClient();
  const beforeData = {
    full_name: target.full_name,
    nip: target.nip,
    role: target.role,
    bidang: target.bidang,
    is_active: target.is_active,
  };
  const nextValues = {
    role: payload.role,
    bidang: payload.bidang.trim(),
    is_active: payload.is_active,
    full_name: payload.full_name.trim(),
    nip: payload.nip.trim(),
  };

  const { data, error } = await client
    .from('profiles')
    .update(nextValues)
    .eq('id', target.id)
    .select('*')
    .single();

  if (error) throw new Error(error.message);
  const updated = data as Profile;

  // Cabut penugasan aktif & sinkronkan sub_activities.pptk_id saat akun dinonaktifkan
  if (target.is_active && !updated.is_active) {
    const { data: activeAssignments } = await client
      .from('user_assignments')
      .select('sub_activity_id')
      .eq('user_id', target.id)
      .eq('is_active', true);

    await client
      .from('user_assignments')
      .update({ is_active: false })
      .eq('user_id', target.id)
      .eq('is_active', true);

    const { data: ownedSubs } = await client
      .from('sub_activities')
      .select('id')
      .eq('pptk_id', target.id);

    const affectedSubIds = new Set<string>([
      ...(activeAssignments ?? []).map((row) => row.sub_activity_id),
      ...(ownedSubs ?? []).map((row) => row.id),
    ]);

    for (const subId of affectedSubIds) {
      await syncSubActivityPptk(client, subId, target.id);
    }
  }

  await recordAuditTrail({
    actor,
    module: 'Manajemen Pengguna',
    action: 'UPDATE_USER_ACCESS',
    entityType: 'profiles',
    entityId: target.id,
    summary: `Memperbarui profil & hak akses ${target.email} (${updated.role}, ${
      updated.is_active ? 'Aktif' : 'Nonaktif'
    })`,
    beforeData,
    afterData: nextValues,
  });

  return updated;
}

export async function fetchUserAssignments(): Promise<UserAssignment[]> {
  const client = assertClient();
  const { data, error } = await client
    .from('user_assignments')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as UserAssignment[];
}

export async function createUserAssignment(
  actor: Profile,
  payload: {
    user_id: string;
    sub_activity_id: string;
    fiscal_year_id: string;
    notes: string;
  },
): Promise<UserAssignment> {
  const client = assertClient();
  const { data, error } = await client
    .from('user_assignments')
    .insert({
      user_id: payload.user_id,
      sub_activity_id: payload.sub_activity_id,
      fiscal_year_id: payload.fiscal_year_id,
      notes: payload.notes.trim(),
      is_active: true,
      assigned_by: actor.id,
    })
    .select('*')
    .single();

  if (error) throw new Error(error.message);
  const created = data as UserAssignment;

  // Sinkronkan juga kolom pptk_id pada sub_activities jika belum terisi
  await client
    .from('sub_activities')
    .update({ pptk_id: payload.user_id })
    .eq('id', payload.sub_activity_id)
    .is('pptk_id', null);

  await recordAuditTrail({
    actor,
    module: 'Penugasan PPTK',
    action: 'ASSIGN_PPTK',
    entityType: 'user_assignments',
    entityId: created.id,
    summary: `Menugaskan PPTK ke subkegiatan (${payload.notes.trim() || 'Penugasan aktif'})`,
    beforeData: null,
    afterData: {
      user_id: created.user_id,
      sub_activity_id: created.sub_activity_id,
      fiscal_year_id: created.fiscal_year_id,
      is_active: created.is_active,
    },
  });

  return created;
}

export async function toggleUserAssignmentActive(
  actor: Profile,
  assignment: UserAssignment,
): Promise<UserAssignment> {
  const client = assertClient();
  const nextActive = !assignment.is_active;
  const { data, error } = await client
    .from('user_assignments')
    .update({ is_active: nextActive })
    .eq('id', assignment.id)
    .select('*')
    .single();

  if (error) throw new Error(error.message);
  const updated = data as UserAssignment;

  if (nextActive) {
    await client
      .from('sub_activities')
      .update({ pptk_id: assignment.user_id })
      .eq('id', assignment.sub_activity_id)
      .is('pptk_id', null);
  } else {
    await syncSubActivityPptk(client, assignment.sub_activity_id, assignment.user_id);
  }

  await recordAuditTrail({
    actor,
    module: 'Penugasan PPTK',
    action: nextActive ? 'ACTIVATE_ASSIGNMENT' : 'DEACTIVATE_ASSIGNMENT',
    entityType: 'user_assignments',
    entityId: assignment.id,
    summary: `${nextActive ? 'Mengaktifkan' : 'Menonaktifkan'} penugasan PPTK`,
    beforeData: { is_active: assignment.is_active },
    afterData: { is_active: nextActive },
  });

  return updated;
}

export async function deleteUserAssignment(
  actor: Profile,
  assignment: UserAssignment,
): Promise<void> {
  const client = assertClient();
  const { error } = await client.from('user_assignments').delete().eq('id', assignment.id);
  if (error) throw new Error(error.message);

  await syncSubActivityPptk(client, assignment.sub_activity_id, assignment.user_id);

  await recordAuditTrail({
    actor,
    module: 'Penugasan PPTK',
    action: 'REMOVE_ASSIGNMENT',
    entityType: 'user_assignments',
    entityId: assignment.id,
    summary: 'Menghapus penugasan PPTK dari subkegiatan',
    beforeData: {
      user_id: assignment.user_id,
      sub_activity_id: assignment.sub_activity_id,
      is_active: assignment.is_active,
    },
    afterData: null,
  });
}
