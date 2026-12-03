// Light and dark. The choice lives in this browser only (localStorage,
// never sent anywhere); with no choice made the device's setting decides.
// The mark is <html data-theme="dark">, read by the dark block at the end
// of app/globals.css.

export const THEME_STORAGE_KEY = 'pick-theme';
export type Theme = 'light' | 'dark';

/**
 * Runs in <head> before the first paint (app/layout.tsx), so a dark-theme
 * visitor never sees a white flash. Plain ES5 and self-contained: it is
 * inlined as text. A browser that blocks storage falls back to the device.
 */
export const THEME_BOOT_SCRIPT = `(function(){try{var t=null;try{t=localStorage.getItem('${THEME_STORAGE_KEY}')}catch(e){}if(t!=='light'&&t!=='dark'){t=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}if(t==='dark'){document.documentElement.setAttribute('data-theme','dark')}}catch(e){}})();`;

export function currentTheme(): Theme {
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
}

export function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  if (theme === 'dark') root.setAttribute('data-theme', 'dark');
  else root.removeAttribute('data-theme');
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Storage blocked: the theme still changes for this page.
  }
}
