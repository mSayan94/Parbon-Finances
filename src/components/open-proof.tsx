'use client';
import { useCallback } from 'react';
import { proofUrl } from '@/lib/data/proof';
import { useToast } from './form';

/** Open a stored proof through a short-lived signed link (the bucket is private). */
export function useOpenProof() {
  const toast = useToast();
  return useCallback(async (path: string) => {
    try { window.open(await proofUrl(path), '_blank', 'noopener'); }
    catch (e) { toast(e instanceof Error ? e.message : 'Could not open the file', 'bad'); }
  }, [toast]);
}
