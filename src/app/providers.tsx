'use client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { InstallProvider } from '@/components/install-app';
import { SessionProvider } from '@/lib/session';

export function Providers({ children }: { children: ReactNode }) {
  const [qc] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true, staleTime: 30_000 } },
      }),
  );
  return (
    <QueryClientProvider client={qc}>
      <SessionProvider>
        <InstallProvider>{children}</InstallProvider>
      </SessionProvider>
    </QueryClientProvider>
  );
}
