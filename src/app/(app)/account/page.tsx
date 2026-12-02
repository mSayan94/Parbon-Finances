'use client';
import { useEffect, useState } from 'react';
import { useSession } from '@/lib/session';
import { biometric } from '@/lib/biometric';
import { enablePush, pushState, type PushState } from '@/lib/push';
import { CONFIG } from '@/lib/config';
import { usePwa } from '@/components/pwa';
import { Card, CardTitle, PageTitle } from '@/components/ui';
import { ThemePicker } from '@/components/theme-toggle';
import { ViewAsPicker } from '@/components/view-as';

const btn = 'rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-onprimary';
const row = 'flex items-center justify-between gap-3 py-3';
const pushText: Record<PushState, string> = {
  unavailable: 'Not available yet on this device',
  'needs-install': 'Install the app first (phones only)',
  ready: 'Get approval reminders on this phone',
  on: 'On for this phone',
  denied: 'Blocked in your phone settings',
};

export default function Account() {
  const s = useSession();
  const pwa = usePwa();
  const uid = s.session!.user.id;
  const [bio, setBio] = useState<{ supported: boolean; on: boolean }>({ supported: false, on: false });
  const [push, setPush] = useState<PushState>('unavailable');
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { void biometric.supported().then((v) => setBio({ supported: v, on: biometric.enabledFor(uid) })); }, [uid]);
  useEffect(() => { void pushState(pwa.installed).then(setPush); }, [pwa.installed]);
  const run = async (f: () => Promise<void>) => {
    setMsg(null);
    try { await f(); } catch (e) { setMsg(e instanceof Error ? e.message : 'Failed'); }
  };

  return (
    <>
      <PageTitle title="Account" sub={s.session?.user.email ?? ''} />
      <Card>
        <CardTitle>This phone</CardTitle>
        <div className="divide-y divide-line">
          <div className={row}>
            <div className="font-medium">Appearance</div>
            <ThemePicker />
          </div>
          <div className={row}>
            <div>
              <div className="font-medium">Face ID / fingerprint</div>
              <div className="text-sm text-muted">{bio.supported ? 'Ask your phone to verify you when the app opens' : 'Not available on this device'}</div>
            </div>
            {bio.supported && (bio.on
              ? <button className={btn} onClick={() => { biometric.disable(); setBio({ ...bio, on: false }); }}>Turn off</button>
              : <button className={btn} onClick={() => run(async () => { await biometric.enable(uid, s.session?.user.email ?? 'user'); setBio({ ...bio, on: true }); })}>Turn on</button>)}
          </div>
          <div className={row}>
            <div>
              <div className="font-medium">Install the app</div>
              <div className="text-sm text-muted">{pwa.installed ? 'Installed' : 'Add it to your home screen'}</div>
            </div>
            {pwa.canInstall && <button className={btn} onClick={pwa.install}>Install</button>}
          </div>
          <div className={row}>
            <div>
              <div className="font-medium">Phone notifications</div>
              <div className="text-sm text-muted">{pushText[push]}</div>
            </div>
            {push === 'ready' && <button className={btn} onClick={() => run(async () => { await enablePush(navigator.platform); setPush('on'); })}>Turn on</button>}
          </div>
          <div className={row}>
            <div className="font-medium">Version {CONFIG.APP_VERSION}</div>
            <button className="text-sm underline" onClick={pwa.checkNow}>Check for updates</button>
          </div>
        </div>
        {msg && <p role="alert" className="mt-2 text-sm text-bad">{msg}</p>}
      </Card>
      <ViewAsPicker />
      <button onClick={s.signOut} className="mt-4 rounded-xl bg-alt px-4 py-2 text-sm font-medium">Sign out</button>
    </>
  );
}
