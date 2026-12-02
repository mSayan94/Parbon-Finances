import { supabase, ok } from '../supabase';

/** What the database wants in p_proof. The file is in private storage before the receipt is recorded. */
export interface Proof { kind_id: string; storage_path: string; file_name: string; mime: string; size_bytes: number; sha256: string }

async function sha256(file: File): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Upload to the private 'proofs' bucket under <user id>/<unique name>, then describe it. Nothing is recorded if this fails. */
export async function uploadProof(file: File, kindId: string, userId: string, limits: { maxBytes?: number; mimes?: string[] }): Promise<Proof> {
  if (limits.maxBytes && file.size > limits.maxBytes) throw new Error(`The file is too large (limit ${Math.round(limits.maxBytes / 1024)} KB)`);
  if (limits.mimes && !limits.mimes.includes(file.type)) throw new Error('This file type is not allowed');
  const hash = await sha256(file);
  const ext = file.name.includes('.') ? file.name.split('.').pop() : 'bin';
  const path = `${userId}/${crypto.randomUUID()}.${ext}`;
  const up = await supabase.storage.from('proofs').upload(path, file, { contentType: file.type, upsert: false });
  if (up.error) throw new Error(up.error.message);
  return { kind_id: kindId, storage_path: path, file_name: file.name, mime: file.type, size_bytes: file.size, sha256: hash };
}
export async function proofUrl(path: string): Promise<string> {
  const r = await supabase.storage.from('proofs').createSignedUrl(path, 300);
  return ok(r as { data: { signedUrl: string } | null; error: { message: string } | null }).signedUrl;
}
