import { useEffect, useState } from 'react';

/**
 * Light / dark "Parket" theme.
 * `auto` follows Telegram's colour scheme (and updates on `themeChanged`);
 * `light` / `dark` are the player's explicit pick, kept on this device.
 */
export type ThemeMode = 'auto' | 'light' | 'dark';
export type Theme = 'light' | 'dark';

const KEY = 'volley:theme:v1';
const GROUND: Record<Theme, { bg: string; bar: string }> = {
  light: { bg: '#f5f4f0', bar: '#ffffff' },
  dark: { bg: '#161513', bar: '#1e1d1a' },
};

const listeners = new Set<() => void>();

export function getThemeMode(): ThemeMode {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'light' || v === 'dark' || v === 'auto') return v;
  } catch {
    /* ignore */
  }
  return 'auto';
}

function telegramScheme(): Theme | null {
  const s = window.Telegram?.WebApp?.colorScheme;
  return s === 'dark' || s === 'light' ? s : null;
}

export function resolveTheme(mode: ThemeMode = getThemeMode()): Theme {
  if (mode !== 'auto') return mode;
  return (
    telegramScheme() ??
    (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
  );
}

/** Put the resolved theme on <html> and paint Telegram's chrome to match. */
export function applyTheme(): Theme {
  const theme = resolveTheme();
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', GROUND[theme].bg);
  const tg = window.Telegram?.WebApp as any;
  tg?.setHeaderColor?.(GROUND[theme].bg);
  tg?.setBackgroundColor?.(GROUND[theme].bg);
  tg?.setBottomBarColor?.(GROUND[theme].bar);
  return theme;
}

export function setThemeMode(mode: ThemeMode): void {
  try {
    localStorage.setItem(KEY, mode);
  } catch {
    /* ignore */
  }
  applyTheme();
  listeners.forEach((l) => l());
}

/** Call once at startup: applies the theme and tracks Telegram/OS changes. */
export function initTheme(): void {
  applyTheme();
  const onChange = () => {
    if (getThemeMode() === 'auto') {
      applyTheme();
      listeners.forEach((l) => l());
    }
  };
  (window.Telegram?.WebApp as any)?.onEvent?.('themeChanged', onChange);
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', onChange);
}

export function useThemeMode(): [ThemeMode, (m: ThemeMode) => void] {
  const [mode, setMode] = useState<ThemeMode>(getThemeMode);
  useEffect(() => {
    const l = () => setMode(getThemeMode());
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);
  return [mode, setThemeMode];
}
