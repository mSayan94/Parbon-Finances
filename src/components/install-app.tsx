'use client';
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import './install-app.css';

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

// The install call to action, shown on the sign-in screen only (phones and small tablets).
// With a native install prompt (Android) it installs; otherwise it shows how to add the app to the home screen.
export function InstallApp() {
  const { platform, install } = useContext(InstallContext);
  const [help, setHelp] = useState(false);
  if (!platform) return null;
  return (
    <div className="ia-wrap">
      <div className="ia-spot">
        <button
          type="button"
          className="ia-btn"
          aria-expanded={install ? undefined : help}
          onClick={() => (install ? install() : setHelp(!help))}
        >
          <span className="ia-inner">
            <svg
              className="ia-curves"
              viewBox="0 0 320 90"
              preserveAspectRatio="none"
              fill="none"
              stroke="#99f6e4"
              strokeWidth="0.9"
              aria-hidden="true"
            >
              <path d="M120 94 C185 78 215 -12 330 22" />
              <path d="M142 98 C200 84 228 4 335 34" />
              <path d="M164 102 C215 90 242 20 340 46" />
            </svg>
            <span className="ia-left">
              <span className="ia-icon" aria-hidden="true">
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <g className="ia-arrow">
                    <path d="M12 3.75v10.5" />
                    <path d="m7.75 10.25 4.25 4.25 4.25-4.25" />
                  </g>
                  <path d="M4.75 16.75v1.5A2.25 2.25 0 0 0 7 20.5h10a2.25 2.25 0 0 0 2.25-2.25v-1.5" />
                </svg>
              </span>
              <span className="ia-copy">
                <span className="ia-eyebrow">
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M12 2 Q12.8 11.2 22 12 Q12.8 12.8 12 22 Q11.2 12.8 2 12 Q11.2 11.2 12 2 Z" />
                  </svg>
                  Recommended
                </span>
                <span className="ia-title">Install Parbon App</span>
                <span className="ia-sub">Fast access · Offline</span>
              </span>
            </span>
            <span className="ia-pill">
              Get
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.3"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M5 12h13m-5.5-5.5L18 12l-5.5 5.5" />
              </svg>
            </span>
          </span>
        </button>
      </div>
      {help && !install && (
        <p className="ia-help" role="status">
          {platform === 'ios'
            ? 'In Safari, tap Share → Add to Home Screen, turn on Open as Web App if shown, then tap Add.'
            : 'In Chrome, open the browser menu and choose Install app or Add to Home screen.'}
        </p>
      )}
    </div>
  );
}
