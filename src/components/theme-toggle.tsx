'use client';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from '@/lib/theme';
export function ThemeToggle() {
  const { set } = useTheme();
  return (
    <button
      type="button"
      className="icon theme"
      aria-label="Toggle theme"
      title="Toggle theme"
      onClick={() =>
        set(getComputedStyle(document.documentElement).colorScheme === 'dark' ? 'light' : 'dark')
      }
    >
      <Sun />
      <Moon />
    </button>
  );
}
