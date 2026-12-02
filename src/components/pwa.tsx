'use client';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

interface BIPEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }
interface PwaCtx { canInstall: boolean; install: () => Promise<void>; updateReady: boolean; applyUpdate: () => void; checkNow: () => Promise<void>; installed: boolean }
const C = createContext<PwaCtx>({ canInstall: false, install: async () => {}, updateReady: false, applyUpdate: () => {}, checkNow: async () => {}, installed: false });
export const usePwa = () => useContext(C);

/** Service-worker update flow carried over from the previous app: a new version waits, the user taps Update,
 *  the page reloads once. Nothing is replaced mid-edit. */
export function PwaProvider({ children }: { children: ReactNode }) {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);
  const [prompt, setPrompt] = useState<BIPEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const reg = useRef<ServiceWorkerRegistration | null>(null);
  const reloading = useRef(false);
  const wantReload = useRef(false); // only reload after the user chose to update; the first install also fires controllerchange

  useEffect(() => {
    setInstalled(window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true);
    const onBip = (e: Event) => { e.preventDefault(); setPrompt(e as BIPEvent); };
    const onInstalled = () => { setPrompt(null); setInstalled(true); };
    window.addEventListener('beforeinstallprompt', onBip);
    window.addEventListener('appinstalled', onInstalled);

    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) {
      const base = process.env.NEXT_PUBLIC_BASE_PATH || '';
      navigator.serviceWorker.register(`${base}/sw.js`, { scope: `${base}/` }).then((r) => {
        reg.current = r;
        if (r.waiting && navigator.serviceWorker.controller) setWaiting(r.waiting);
        r.addEventListener('updatefound', () => {
          const w = r.installing;
          w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) setWaiting(w); });
        });
      }).catch(() => { /* offline or blocked: the app still works online */ });
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!wantReload.current || reloading.current) return;
        reloading.current = true; location.reload();
      });
      const onVis = () => { if (document.visibilityState === 'visible') reg.current?.update().catch(() => {}); };
      document.addEventListener('visibilitychange', onVis);
      return () => { document.removeEventListener('visibilitychange', onVis); window.removeEventListener('beforeinstallprompt', onBip); window.removeEventListener('appinstalled', onInstalled); };
    }
    return () => { window.removeEventListener('beforeinstallprompt', onBip); window.removeEventListener('appinstalled', onInstalled); };
  }, []);

  const install = useCallback(async () => { if (!prompt) return; await prompt.prompt(); await prompt.userChoice; setPrompt(null); }, [prompt]);
  const applyUpdate = useCallback(() => { wantReload.current = true; waiting?.postMessage({ type: 'SKIP_WAITING' }); setTimeout(() => { if (!reloading.current) location.reload(); }, 2500); }, [waiting]);
  const checkNow = useCallback(async () => { await reg.current?.update().catch(() => {}); }, []);

  return (
    <C.Provider value={{ canInstall: !!prompt, install, updateReady: !!waiting, applyUpdate, checkNow, installed }}>
      {children}
      {waiting && (
        <div role="status" className="fixed inset-x-3 bottom-24 z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-2xl bg-primary px-4 py-3 text-onprimary shadow-xl lg:bottom-6">
          <span className="text-sm font-medium">A new version is ready</span>
          <button onClick={applyUpdate} className="rounded-xl bg-white/20 px-3 py-1.5 text-sm font-semibold">Update</button>
        </div>
      )}
    </C.Provider>
  );
}
