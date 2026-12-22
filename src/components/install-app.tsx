'use client';
import { Download } from 'lucide-react';
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';

interface InstallPromptEvent extends Event {
  prompt(): Promise<unknown>;
}

type Platform = 'ios' | 'android';

const InstallContext = createContext<{
  platform: Platform | null;
  install: (() => Promise<void>) | null;
}>({ platform: null, install: null });

export function InstallProvider({ children }: { children: ReactNode }) {
  const [platform, setPlatform] = useState<Platform | null>(null);
  const [installed, setInstalled] = useState(false);
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);

  useEffect(() => {
    const standalone = window.matchMedia('(display-mode: standalone)');
    const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone;
    const ua = navigator.userAgent;
    const ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    const android = /Android/i.test(ua);
    setPlatform(ios ? 'ios' : android ? 'android' : null);
    setInstalled(standalone.matches || iosStandalone === true);

    const onPrompt = (event: Event) => {
      const installPrompt = event as InstallPromptEvent;
      if (!android || typeof installPrompt.prompt !== 'function') return;
      installPrompt.preventDefault();
      setPrompt(installPrompt);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPrompt(null);
    };
    const onDisplayMode = (event: MediaQueryListEvent) => {
      if (event.matches) onInstalled();
    };

    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    standalone.addEventListener('change', onDisplayMode);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
      standalone.removeEventListener('change', onDisplayMode);
    };
  }, []);

  async function install() {
    if (!prompt) return;
    setPrompt(null);
    try {
      await prompt.prompt();
    } catch {
      // The browser menu instructions remain available if the native prompt fails.
    }
  }

  return (
    <InstallContext.Provider
      value={{ platform: installed ? null : platform, install: prompt ? install : null }}
    >
      {children}
    </InstallContext.Provider>
  );
}

export function InstallApp() {
  const { platform, install } = useContext(InstallContext);
  if (!platform) return null;
  if (install) {
    return (
      <button type="button" className="link" onClick={install}>
        <Download size={16} aria-hidden="true" /> Install Parbon
      </button>
    );
  }

  return (
    <details className="install-help">
      <summary className="link">
        <Download size={16} aria-hidden="true" /> Install Parbon
      </summary>
      {platform === 'ios' ? (
        <p>In Safari, tap Share → Add to Home Screen, turn on Open as Web App if shown, then tap Add.</p>
      ) : (
        <p>In Chrome, open the browser menu and choose Install app or Add to Home screen.</p>
      )}
    </details>
  );
}
