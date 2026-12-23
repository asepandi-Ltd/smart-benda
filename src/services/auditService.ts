import { supabase } from '../lib/supabase.ts';
import type { AuditLog, Profile } from '../types/smartbpp.ts';

function assertClient() {
  if (!supabase) {
    throw new Error('Koneksi Supabase belum dikonfigurasi.');
  }
  return supabase;
}

export interface AuditRecordPayload {
  actor: Profile;
  module: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  summary: string;
  beforeData?: Record<string, unknown> | null;
  afterData?: Record<string, unknown> | null;
}

export async function recordAuditTrail(payload: AuditRecordPayload): Promise<void> {
  if (!supabase || payload.actor.id.startsWith('preview-')) return;

  const { error } = await supabase.from('audit_logs').insert({
    actor_id: payload.actor.id,
    actor_email: payload.actor.email,
    actor_role: payload.actor.role,
    module: payload.module,
    action: payload.action,
    entity_type: payload.entityType,
    entity_id: payload.entityId ?? null,
    summary: payload.summary,
    before_data: payload.beforeData ?? null,
    after_data: payload.afterData ?? null,
  });

  if (error) {
    console.error('Gagal mencatat audit trail:', error.message);
  }
}

export async function fetchAuditLogs(limit = 100): Promise<AuditLog[]> {
  const client = assertClient();
  const { data, error } = await client
    .from('audit_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) throw new Error(error.message);
  return (data ?? []) as AuditLog[];
}
