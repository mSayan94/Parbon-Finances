'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Fingerprint } from 'lucide-react';
import { useSession } from '@/lib/session';
import { Shell } from './shell';
import { Skeleton } from './ui';
import { t } from '@/lib/i18n';
import { AccessRequestPanel } from './access-request';

export function Gate({ children }: { children: ReactNode }) {
  const s = useSession(); const r = useRouter();
  // A person with a temporary password must choose their own before anything else (the sign-in page shows that step).
  useEffect(() => { if (s.status === 'out' || (s.status === 'in' && s.recovery)) r.replace('/sign-in/'); }, [s.status, s.recovery, r]);
  if (s.status === 'locked') return <LockScreen />;
  if (s.status !== 'in' || s.recovery) return <Splash />;
  if (!s.ready) return <Splash orgMissing={s.orgs.length === 0} />;
  return <Shell>{children}</Shell>;
}

function Splash({ orgMissing }: { orgMissing?: boolean }) {
  const s = useSession();
  const [slow, setSlow] = useState(false);
  useEffect(() => { const t = setTimeout(() => setSlow(true), 8000); return () => clearTimeout(t); }, []);
  if (s.bootError || slow) {
    return (
      <div className="mx-auto max-w-md p-6 pt-24 text-center">
        <div className="mb-4 text-3xl font-extrabold text-primary">নিধি</div>
        <p role="alert" className="rounded-2xl bg-warnbg p-4 text-sm text-warn">{s.bootError ? s.bootError.message : 'This is taking longer than usual. Your connection may be slow.'}</p>
        <div className="mt-4 flex justify-center gap-3">
          <button onClick={() => { setSlow(false); s.retry(); }} className="rounded-2xl bg-primary px-5 py-2.5 text-sm font-semibold text-onprimary">Try again</button>
          <button onClick={() => location.reload()} className="rounded-2xl bg-alt px-5 py-2.5 text-sm font-semibold">Reload</button>
        </div>
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-md p-6 pt-24">
      <div className="mb-6 text-center text-3xl font-extrabold text-primary">নিধি</div>
      {orgMissing && s.status === 'in' && s.orgs.length === 0
        ? <p className="rounded-2xl bg-warnbg p-4 text-sm text-warn">Your account is not a member of any organisation yet. Ask an admin to invite you, or request access below.
            <button onClick={s.signOut} className="mt-3 block font-semibold underline">Sign out</button></p>
        : <><Skeleton className="h-24" /><Skeleton className="mt-3 h-24" /></>}
      {orgMissing && s.status === 'in' && s.orgs.length === 0 && <AccessRequestPanel />}
    </div>
  );
}

export function LockScreen() {
  const s = useSession(); const [busy, setBusy] = useState(false); const [failed, setFailed] = useState(false);
  const go = async () => { setBusy(true); const okk = await s.unlock(); setFailed(!okk); setBusy(false); };
  useEffect(() => { void go(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  return (
    <div className="grid min-h-dvh place-items-center p-6">
      <div className="glass w-full max-w-sm p-8 text-center">
        <div className="mx-auto mb-4 grid h-20 w-20 place-items-center rounded-full bg-primary text-onprimary shadow-[var(--glow)]"><Fingerprint size={40} /></div>
        <h1 className="text-xl font-bold">{t.lock.title}</h1><p className="mt-1 text-sm text-muted">{t.lock.hint}</p>
        {failed && <p role="alert" className="mt-3 text-sm text-bad">Could not verify. Try again.</p>}
        <button disabled={busy} onClick={go} className="mt-5 w-full rounded-2xl bg-primary py-3 font-semibold text-onprimary">{t.lock.retry}</button>
        <button onClick={s.signOut} className="mt-3 text-sm text-muted underline">{t.lock.other}</button>
      </div>
    </div>
  );
}
