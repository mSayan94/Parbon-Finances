'use client';
import { useCallback, useEffect, useState } from 'react';

export type ThemeChoice = 'system' | 'light' | 'dark';
const KEY = 'nidhi.theme';
const read = (): ThemeChoice => { try { const v = localStorage.getItem(KEY); return v === 'light' || v === 'dark' ? v : 'system'; } catch { return 'system'; } };

/** Apply the choice to the page: light and dark are forced, system follows the phone. Also tints the browser bar. */
export function applyTheme(choice: ThemeChoice) {
  const root = document.documentElement;
  if (choice === 'system') root.removeAttribute('data-theme'); else root.dataset.theme = choice;
  const dark = choice === 'dark' || (choice === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  let meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) { meta = document.createElement('meta'); meta.setAttribute('name', 'theme-color'); document.head.appendChild(meta); }
  meta.setAttribute('content', dark ? '#0B0D14' : '#4F46E5');
}

export function useTheme() {
  const [choice, setChoice] = useState<ThemeChoice>('system');
  useEffect(() => { setChoice(read()); }, []);
  const set = useCallback((c: ThemeChoice) => {
    setChoice(c); try { if (c === 'system') localStorage.removeItem(KEY); else localStorage.setItem(KEY, c); } catch { /* the choice still applies for this visit */ }
    applyTheme(c);
  }, []);
  return { choice, set };
}
/** Runs before the page paints, so a saved choice never flashes the wrong colours. */
export const THEME_BOOT = "try{var t=localStorage.getItem('nidhi.theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}";
