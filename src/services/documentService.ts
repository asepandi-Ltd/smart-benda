import { supabase } from '../lib/supabase.ts';
import type {
  DocumentCategory,
  DocumentGroupName,
  DocumentVerificationStatus,
  DocumentVersionEntry,
  Profile,
  SpjDocument,
  TransactionRecord,
  TransactionSpjStatus,
} from '../types/smartbpp.ts';
import { recordAuditTrail } from './auditService.ts';

export const SPJ_BUCKET_NAME = 'spj-documents';
export const MAX_SPJ_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
export const ALLOWED_SPJ_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
] as const;

const ALLOWED_EXTENSIONS = ['.pdf', '.jpg', '.jpeg', '.png', '.webp', '.docx', '.xlsx'] as const;

function assertClient() {
  if (!supabase) {
    throw new Error('Koneksi Supabase belum dikonfigurasi.');
  }
  return supabase;
}

export function validateSpjFile(file: File): string | null {
  if (!file) return 'Pilih file dokumen terlebih dahulu.';
  if (file.size <= 0) return 'File dokumen tidak boleh kosong.';
  if (file.size > MAX_SPJ_FILE_SIZE_BYTES) {
    return 'Ukuran file melebihi batas maksimal 10 MB.';
  }
  const lower = file.name.toLowerCase();
  const hasValidExt = ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext));
  const hasValidMime = ALLOWED_SPJ_MIME_TYPES.includes(
    file.type as (typeof ALLOWED_SPJ_MIME_TYPES)[number],
  );
  if (!hasValidExt || (file.type !== '' && !hasValidMime)) {
    return 'Format dan tipe MIME file harus sesuai (PDF, JPG/JPEG, PNG, WEBP, DOCX, atau XLSX).';
  }
  return null;
}

export function resolveSafeMimeType(file: File): string {
  if (
    ALLOWED_SPJ_MIME_TYPES.includes(file.type as (typeof ALLOWED_SPJ_MIME_TYPES)[number])
  ) {
    return file.type;
  }
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.docx')) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (lower.endsWith('.xlsx')) {
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  }
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

export function buildSafeStoragePath(params: {
  uploaderId: string;
  subActivityId: string;
  originalName: string;
}): string {
  const dotIdx = params.originalName.lastIndexOf('.');
  const rawBase = dotIdx > 0 ? params.originalName.slice(0, dotIdx) : params.originalName;
  const rawExt = dotIdx > 0 ? params.originalName.slice(dotIdx).toLowerCase() : '';
  const safeBase =
    rawBase
      .normalize('NFKD')
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || 'dokumen-spj';
  const safeExt = (ALLOWED_EXTENSIONS as readonly string[]).includes(rawExt) ? rawExt : '';
  const uniqueSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  // Prefix pertama wajib auth.uid() agar sesuai kebijakan RLS storage.objects
  return `${params.uploaderId}/${params.subActivityId}/${uniqueSuffix}-${safeBase}${safeExt}`;
}

export async function fetchDocuments(): Promise<SpjDocument[]> {
  const client = assertClient();
  const { data, error } = await client
    .from('documents')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return ((data ?? []) as SpjDocument[]).map((d) => ({
    ...d,
    file_size: Number(d.file_size ?? 0),
    version_number: Number(d.version_number ?? 1),
    previous_versions: Array.isArray(d.previous_versions) ? d.previous_versions : [],
  }));
}

export async function uploadSpjDocument(
  actor: Profile,
  params: {
    file: File;
    subActivityId: string;
    transactionId: string | null;
    proposalId?: string | null;
    documentTypeId?: string | null;
    documentGroup?: DocumentGroupName | string;
    category: DocumentCategory;
  },
): Promise<SpjDocument> {
  const validationError = validateSpjFile(params.file);
  if (validationError) {
    throw new Error(validationError);
  }

  const client = assertClient();
  const safeMime = resolveSafeMimeType(params.file);
  const storagePath = buildSafeStoragePath({
    uploaderId: actor.id,
    subActivityId: params.subActivityId,
    originalName: params.file.name,
  });

  const { error: uploadError } = await client.storage
    .from(SPJ_BUCKET_NAME)
    .upload(storagePath, params.file, {
      contentType: safeMime,
      upsert: false,
    });

  if (uploadError) {
    throw new Error(`Gagal mengunggah ke Supabase Storage: ${uploadError.message}`);
  }

  const { data, error: dbError } = await client
    .from('documents')
    .insert({
      transaction_id: params.transactionId || null,
      proposal_id: params.proposalId || null,
      sub_activity_id: params.subActivityId,
      uploaded_by: actor.id,
      document_type_id: params.documentTypeId || null,
      document_group: params.documentGroup || 'Dokumen Pembayaran',
      category: params.category,
      file_name: params.file.name,
      storage_path: storagePath,
      mime_type: safeMime,
      file_size: params.file.size,
      version_number: 1,
      previous_versions: [],
      verification_status: 'MENUNGGU',
      verifier_note: '',
    })
    .select('*')
    .single();

  if (dbError) {
    await client.storage.from(SPJ_BUCKET_NAME).remove([storagePath]);
    throw new Error(dbError.message);
  }

  const created = data as SpjDocument;

  await recordAuditTrail({
    actor,
    module: 'Dokumentasi SPJ',
    action: 'UPLOAD_DOCUMENT',
    entityType: 'documents',
    entityId: created.id,
    summary: `Mengunggah dokumen ${created.category}: ${created.file_name}`,
    beforeData: null,
    afterData: {
      category: created.category,
      document_group: created.document_group,
      file_name: created.file_name,
      file_size: created.file_size,
      transaction_id: created.transaction_id,
      proposal_id: created.proposal_id,
      verification_status: created.verification_status,
    },
  });

  return {
    ...created,
    file_size: Number(created.file_size ?? 0),
    version_number: Number(created.version_number ?? 1),
    previous_versions: Array.isArray(created.previous_versions) ? created.previous_versions : [],
  };
}

export async function replaceReturnedSpjDocument(
  actor: Profile,
  existing: SpjDocument,
  newFile: File,
): Promise<SpjDocument> {
  const validationError = validateSpjFile(newFile);
  if (validationError) {
    throw new Error(validationError);
  }

  const client = assertClient();
  const safeMime = resolveSafeMimeType(newFile);
  const nextPath = buildSafeStoragePath({
    uploaderId: actor.id,
    subActivityId: existing.sub_activity_id,
    originalName: newFile.name,
  });

  const { error: uploadError } = await client.storage
    .from(SPJ_BUCKET_NAME)
    .upload(nextPath, newFile, {
      contentType: safeMime,
      upsert: false,
    });

  if (uploadError) {
    throw new Error(`Gagal mengunggah file perbaikan: ${uploadError.message}`);
  }

  const prevHistory: DocumentVersionEntry[] = Array.isArray(existing.previous_versions)
    ? existing.previous_versions
    : [];
  const currentVersion = Number(existing.version_number ?? 1);
  const nextHistory: DocumentVersionEntry[] = [
    ...prevHistory,
    {
      version: currentVersion,
      file_name: existing.file_name,
      storage_path: existing.storage_path,
      uploaded_at: existing.updated_at || existing.created_at,
      note: existing.verifier_note || undefined,
    },
  ];

  const { data, error: dbError } = await client
    .from('documents')
    .update({
      file_name: newFile.name,
      storage_path: nextPath,
      mime_type: safeMime,
      file_size: newFile.size,
      version_number: currentVersion + 1,
      previous_versions: nextHistory,
      verification_status: 'MENUNGGU',
      verifier_note: '',
    })
    .eq('id', existing.id)
    .select('*')
    .single();

  if (dbError) {
    await client.storage.from(SPJ_BUCKET_NAME).remove([nextPath]);
    throw new Error(dbError.message);
  }

  const updated = data as SpjDocument;

  await recordAuditTrail({
    actor,
    module: 'Dokumentasi SPJ',
    action: 'RESUBMIT_DOCUMENT',
    entityType: 'documents',
    entityId: existing.id,
    summary: `Mengunggah revisi v${currentVersion + 1} dokumen ${existing.category}: ${newFile.name}`,
    beforeData: {
      file_name: existing.file_name,
      version_number: currentVersion,
      verification_status: existing.verification_status,
    },
    afterData: {
      file_name: updated.file_name,
      version_number: currentVersion + 1,
      verification_status: updated.verification_status,
    },
  });

  return {
    ...updated,
    file_size: Number(updated.file_size ?? 0),
    version_number: Number(updated.version_number ?? currentVersion + 1),
    previous_versions: Array.isArray(updated.previous_versions) ? updated.previous_versions : [],
  };
}

export async function verifySpjDocumentByBpp(
  actor: Profile,
  existing: SpjDocument,
  status: DocumentVerificationStatus,
  verifierNote: string,
): Promise<SpjDocument> {
  const client = assertClient();
  const nextValues = {
    verification_status: status,
    verifier_note: verifierNote.trim(),
    verified_by: actor.id,
    verified_at: new Date().toISOString(),
  };

  const { data, error } = await client
    .from('documents')
    .update(nextValues)
    .eq('id', existing.id)
    .select('*')
    .single();

  if (error) throw new Error(error.message);
  const updated = data as SpjDocument;

  await recordAuditTrail({
    actor,
    module: 'Verifikasi SPJ',
    action: `DOC_${status}`,
    entityType: 'documents',
    entityId: existing.id,
    summary: `Memperbarui verifikasi dokumen ${existing.file_name} menjadi ${status}`,
    beforeData: {
      verification_status: existing.verification_status,
      verifier_note: existing.verifier_note,
    },
    afterData: {
      verification_status: status,
      verifier_note: verifierNote.trim(),
    },
  });

  return {
    ...updated,
    file_size: Number(updated.file_size ?? 0),
    version_number: Number(updated.version_number ?? 1),
    previous_versions: Array.isArray(updated.previous_versions) ? updated.previous_versions : [],
  };
}

export async function updateTransactionSpjStatusRpc(params: {
  transactionId: string;
  spjStatus: TransactionSpjStatus;
  note: string;
}): Promise<TransactionRecord> {
  const client = assertClient();
  const { data, error } = await client.rpc('update_transaction_spj_status', {
    target_tx_id: params.transactionId,
    next_spj_status: params.spjStatus,
    note_text: params.note.trim(),
  });
  if (error) throw new Error(error.message);
  const tx = data as TransactionRecord;
  return {
    ...tx,
    gross_amount: Number(tx.gross_amount ?? 0),
    tax_amount: Number(tx.tax_amount ?? 0),
    net_amount: Number(tx.net_amount ?? 0),
  };
}

export async function createPrivateSignedUrl(
  storagePath: string,
  expiresInSeconds = 120,
): Promise<string> {
  const client = assertClient();
  const { data, error } = await client.storage
    .from(SPJ_BUCKET_NAME)
    .createSignedUrl(storagePath, expiresInSeconds);

  if (error || !data?.signedUrl) {
    throw new Error(error?.message || 'Gagal membuat signed URL dokumen privat.');
  }
  return data.signedUrl;
}
