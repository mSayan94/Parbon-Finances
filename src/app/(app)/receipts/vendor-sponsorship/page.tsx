'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useShell } from '@/components/shell';

/** Kept so old links work: a sponsor paying a vendor is recorded on the expense. */
export default function Redirect() {
  const r = useRouter(); const shell = useShell();
  useEffect(() => { r.replace('/expenses/'); shell.openLog('expense', { bySponsor: true }); }, [r, shell]);
  return null;
}
