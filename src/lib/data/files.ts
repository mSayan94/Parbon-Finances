import { supabase } from '../supabase';

export type OpenedFile = { url: string; filename: string; mime_type: string; expires_in: number };

/**
 * Asks the file-access Edge Function for a short-lived signed URL. The function checks the
 * signed-in user against parbon.get_file_access; the browser never sees a storage key or a
 * service credential. Call this on demand: URLs expire after about a minute.
 */
export async function openFile(
  fileId: string,
  disposition: 'inline' | 'download' = 'inline',
): Promise<OpenedFile> {
  const { data, error } = await supabase.functions.invoke('file-access', {
    body: { file_id: fileId, disposition },
  });
  if (error) {
    const body = await (error as { context?: Response }).context?.json?.().catch(() => null);
    throw new Error(body?.error ?? 'The file could not be opened. Try again.');
  }
  return data as OpenedFile;
}

export const previewKind = (mime: string): 'image' | 'pdf' | 'other' =>
  mime.startsWith('image/') ? 'image' : mime === 'application/pdf' ? 'pdf' : 'other';
