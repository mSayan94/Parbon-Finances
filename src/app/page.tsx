'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

export default function Index() {
  const r = useRouter();
  useEffect(() => {
    r.replace('/home/');
  }, [r]);
  return null;
}
