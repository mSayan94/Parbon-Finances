'use client';
import type { Session } from '@supabase/supabase-js';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import { biometric } from './biometric';
import { supabase } from './supabase';

type Auth = {
  session: Session | null;
  status: 'loading' | 'in' | 'out' | 'locked';
  recovery: boolean;
  unlock: () => Promise<boolean>;
  signOut: () => Promise<void>;
};
const SessionContext = createContext<Auth | null>(null);
export function useSession() {
  const auth = useContext(SessionContext);
  if (!auth) throw new Error('Session provider missing');
  return auth;
}
export function SessionProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [session, setSession] = useState<Session | null | undefined>();
  const [recovery, setRecovery] = useState(false);
  const [locked, setLocked] = useState(false);
  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === 'INITIAL_SESSION') setLocked(!!s && biometric.enabledFor(s.user.id));
      if (event === 'PASSWORD_RECOVERY') setRecovery(true);
      if (event === 'SIGNED_OUT') {
        qc.clear();
        setRecovery(false);
        setLocked(false);
      }
    });
    return () => sub.subscription.unsubscribe();
  }, [qc]);
  const status = session === undefined ? 'loading' : !session ? 'out' : locked ? 'locked' : 'in';
  return (
    <SessionContext.Provider
      value={{
        session: session ?? null,
        status,
        recovery: recovery || !!session?.user.user_metadata.must_change_password,
        async unlock() {
          const valid = await biometric.verify();
          if (valid) setLocked(false);
          return valid;
        },
        async signOut() {
          const { error } = await supabase.auth.signOut({ scope: 'local' });
          if (error) throw error;
        },
      }}
    >
      {children}
    </SessionContext.Provider>
  );
}
