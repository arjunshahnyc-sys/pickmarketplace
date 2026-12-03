'use client';

// The light/dark switch in the header. The theme itself is applied before
// first paint by the script in app/layout.tsx (lib/theme.ts); this button
// only flips it and remembers the choice in this browser.

import { useEffect, useSyncExternalStore } from 'react';
import { Moon, Sun } from 'lucide-react';
import { applyTheme, currentTheme, THEME_STORAGE_KEY, type Theme } from '@/lib/theme';

// The theme lives on <html data-theme>; the button reads it from there, so
// two toggles on one page (desktop and phone headers) can never disagree.
function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}

export function ThemeToggle({ className = '' }: { className?: string }) {
  // The server cannot see the visitor's theme: it renders the light button
  // and the browser corrects it on hydration.
  const theme = useSyncExternalStore<Theme>(subscribe, currentTheme, () => 'light');

  // Follow the device while the visitor has made no choice of their own.
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      let chosen: string | null = null;
      try {
        chosen = localStorage.getItem(THEME_STORAGE_KEY);
      } catch {
        chosen = null;
      }
      if (chosen === 'light' || chosen === 'dark') return;
      if (media.matches) document.documentElement.setAttribute('data-theme', 'dark');
      else document.documentElement.removeAttribute('data-theme');
    };
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  const dark = theme === 'dark';
  return (
    <button
      type="button"
      onClick={() => applyTheme(currentTheme() === 'dark' ? 'light' : 'dark')}
      aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      aria-pressed={dark}
      title={dark ? 'Light mode' : 'Dark mode'}
      className={`text-pick-muted hover:text-pick-teal transition-colors ${className}`}
    >
      {dark ? <Sun className="w-5 h-5" aria-hidden="true" /> : <Moon className="w-5 h-5" aria-hidden="true" />}
    </button>
  );
}
