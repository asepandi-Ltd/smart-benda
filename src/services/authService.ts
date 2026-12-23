import type { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase.ts';
import type { Profile } from '../types/smartbpp.ts';

function assertClient() {
  if (!supabase) {
    throw new Error('Konfigurasi Supabase (VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY) belum tersedia.');
  }
  return supabase;
}

export async function getCurrentSession(): Promise<Session | null> {
  const client = assertClient();
  const { data, error } = await client.auth.getSession();
  if (error) throw new Error(error.message);
  return data.session;
}

export async function fetchProfileByUserId(userId: string): Promise<{
  profile: Profile | null;
  schemaMissing: boolean;
}> {
  const client = assertClient();
  const { data, error } = await client
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle();

  if (error) {
    const missing =
      error.code === '42P01' ||
      error.code === 'PGRST205' ||
      (error.message.toLowerCase().includes('profiles') &&
        error.message.toLowerCase().includes('does not exist'));
    if (missing) {
      return { profile: null, schemaMissing: true };
    }
    throw new Error(error.message);
  }

  return { profile: (data as Profile | null) ?? null, schemaMissing: false };
}

export async function signInWithEmail(email: string, password: string): Promise<void> {
  const client = assertClient();
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.message);
}

export async function signUpWithEmail(params: {
  email: string;
  password: string;
  fullName: string;
  nip: string;
  bidang: string;
}): Promise<{ needsEmailConfirmation: boolean }> {
  const client = assertClient();
  const { data, error } = await client.auth.signUp({
    email: params.email,
    password: params.password,
    options: {
      data: {
        full_name: params.fullName,
        nip: params.nip,
        bidang: params.bidang,
      },
    },
  });
  if (error) throw new Error(error.message);
  return { needsEmailConfirmation: Boolean(data.user && !data.session) };
}

export async function signOutSession(): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.auth.signOut();
  if (error) throw new Error(error.message);
}
