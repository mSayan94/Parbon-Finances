'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/** Kept so old links work; reimbursements and direct payments are bills in Spending now. */
export default function Claims() {
  const r = useRouter();
  useEffect(() => { r.replace('/expenses/?filter=review'); }, [r]);
  return null;
}
