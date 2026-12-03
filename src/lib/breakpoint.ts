'use client';
import { useEffect, useState } from 'react';

export type Size = 'phone' | 'tablet' | 'desktop' | 'wide';
const read = (): Size => (typeof window === 'undefined' ? 'phone' : window.matchMedia('(min-width: 1792px)').matches ? 'wide' : window.matchMedia('(min-width: 1280px)').matches ? 'desktop' : window.matchMedia('(min-width: 768px)').matches ? 'tablet' : 'phone');
/** Which layout to draw: phone (< 768), tablet, desktop (>= 1280) or wide (>= 1792 px). Layout that only needs CSS uses Tailwind breakpoints instead. */
export function useBreakpoint(): Size {
  const [size, setSize] = useState<Size>('phone');
  useEffect(() => {
    const qs = ['(min-width: 768px)', '(min-width: 1280px)', '(min-width: 1792px)'].map((q) => window.matchMedia(q)); const on = () => setSize(read()); on();
    qs.forEach((q) => q.addEventListener('change', on)); return () => qs.forEach((q) => q.removeEventListener('change', on));
  }, []);
  return size;
}
