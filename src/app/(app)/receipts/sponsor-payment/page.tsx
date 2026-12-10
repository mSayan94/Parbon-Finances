'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useShell } from '@/components/shell';

/** Kept so old links work: money received is entered in the one entry sheet. */
export default function Redirect() {
  const r = useRouter(); const shell = useShell();
  useEffect(() => { r.replace('/receipts/?tab=sponsors'); shell.openLog('receive', { who: 'sponsor' }); }, [r, shell]);
  return null;
}
