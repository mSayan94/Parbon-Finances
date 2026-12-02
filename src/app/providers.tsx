'use client';
import { useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SessionProvider } from '@/lib/session';
import { PwaProvider } from '@/components/pwa';
import { ToastProvider } from '@/components/form';

export function Providers({ children }: { children: ReactNode }) {
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true, staleTime: 30_000 } } }));
  return (
    <QueryClientProvider client={qc}>
      <SessionProvider><PwaProvider><ToastProvider>{children}</ToastProvider></PwaProvider></SessionProvider>
    </QueryClientProvider>
  );
}
