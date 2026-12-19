'use client';
import { useEffect, type ReactNode, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from '@/lib/session';
import { Brand } from './brand';

export function Gate({ children }: { children: ReactNode }) {
  const s = useSession();
  const router = useRouter();
  const [error, setError] = useState(false);
  useEffect(() => {
    if (s.status === 'out' || s.recovery) router.replace('/sign-in/');
  }, [s.status, s.recovery, router]);
  if (s.status === 'in' && !s.recovery) return children;
  return (
    <div className="center">
      <Brand />
      {s.status === 'locked' ? (
        <>
          <button type="button" className="primary" onClick={async () => setError(!(await s.unlock()))}>
            Unlock with device
          </button>
          {error && <p role="alert">Could not verify your identity.</p>}
          <button type="button" onClick={s.signOut}>
            Sign in with password
          </button>
        </>
      ) : (
        <p role="status">Opening Parbon…</p>
      )}
    </div>
  );
}
