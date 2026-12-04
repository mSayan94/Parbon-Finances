'use client';
import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme, type ThemeChoice } from '@/lib/theme';

const NEXT: Record<ThemeChoice, ThemeChoice> = { light: 'dark', dark: 'system', system: 'light' };
const LABEL: Record<ThemeChoice, string> = { light: 'Light', dark: 'Dark', system: 'Automatic' };

/** One tap cycles Light, Dark, Automatic (follows the phone). */
export function ThemeToggle({ className = '' }: { className?: string }) {
  const { choice, set } = useTheme(); const Icon = choice === 'light' ? Sun : choice === 'dark' ? Moon : Monitor;
  return (
    <button type="button" onClick={() => set(NEXT[choice])} aria-label={`Theme: ${LABEL[choice]}. Tap to change`} title={`Theme: ${LABEL[choice]}`}
      className={`grid h-10 w-10 place-items-center rounded-ctl bg-alt text-ink ${className}`}><Icon size={17} /></button>
  );
}

/** The same choice as three labelled buttons, for the Account page. */
export function ThemePicker() {
  const { choice, set } = useTheme();
  return (
    <div role="radiogroup" aria-label="Theme" className="flex rounded-xl bg-alt p-1">
      {(['light', 'dark', 'system'] as ThemeChoice[]).map((c) => (
        <button key={c} role="radio" aria-checked={choice === c} onClick={() => set(c)} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${choice === c ? 'bg-surface text-primary shadow-sm' : 'text-muted'}`}>{LABEL[c]}</button>
      ))}
    </div>
  );
}
