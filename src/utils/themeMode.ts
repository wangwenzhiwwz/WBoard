/**
 * App-wide color theme mode (light / dark / follow system).
 * Kept separate from the mind-map node themes in `theme.ts`.
 */

import { useSyncExternalStore } from 'react';

export type ThemeMode = 'light' | 'dark' | 'system';

const STORAGE_KEY = 'wboard_theme_mode';

const systemQuery = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null;

export function getStoredThemeMode(): ThemeMode {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  } catch {
    /* storage may be unavailable (private mode) */
  }
  return 'system';
}

export function storeThemeMode(mode: ThemeMode): void {
  try {
    localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    /* ignore */
  }
}

export function systemPrefersDark(): boolean {
  return systemQuery()?.matches ?? false;
}

/** Resolve the effective dark state for a given mode. */
export function isDarkMode(mode: ThemeMode): boolean {
  return mode === 'dark' || (mode === 'system' && systemPrefersDark());
}

/** Apply the resolved theme to the document root so Tailwind `dark:` variants work. */
export function applyThemeMode(mode: ThemeMode): boolean {
  const dark = isDarkMode(mode);
  const root = document.documentElement;
  root.classList.toggle('dark', dark);
  root.style.colorScheme = dark ? 'dark' : 'light';
  return dark;
}

/** Subscribe to OS preference changes. Returns an unsubscribe function. */
export function watchSystemTheme(onChange: () => void): () => void {
  const query = systemQuery();
  if (!query) return () => {};
  if (typeof query.addEventListener === 'function') {
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }
  // Safari < 14 fallback
  const legacy = query as MediaQueryList & {
    addListener?: (cb: () => void) => void;
    removeListener?: (cb: () => void) => void;
  };
  legacy.addListener?.(onChange);
  return () => legacy.removeListener?.(onChange);
}

/**
 * React hook: the effective dark state for a mode, reacting live to OS changes
 * while in "system" mode. Safe for canvas content that needs theme-aware colors.
 */
export function useIsDark(mode: ThemeMode): boolean {
  const systemDark = useSyncExternalStore(watchSystemTheme, systemPrefersDark, () => false);
  return mode === 'dark' || (mode === 'system' && systemDark);
}
