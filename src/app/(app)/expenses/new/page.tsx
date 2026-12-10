'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useShell } from '@/components/shell';

/** Kept so old links work: expenses are entered in the one entry sheet. */
export default function NewExpense() {
  const r = useRouter(); const shell = useShell();
  useEffect(() => { r.replace('/expenses/'); shell.openLog('expense'); }, [r, shell]);
  return null;
}
