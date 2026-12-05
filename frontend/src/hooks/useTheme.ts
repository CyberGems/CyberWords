import { useEffect, useState } from 'react';
import type { ThemeId } from '../types';
import { tintFaceOf, tintVars } from '../lib/tints';

/**
 * Theme resolution follows the suite convention: a default (own-brand) theme,
 * a sober gray theme and a warm light theme. "system" is not a fourth look,
 * it picks between the app's own dark face and light, matching CyberPaste.
 */
const THEME_CLASSES = ['cyberwords', 'gray', 'light'] as const;

export type EffectiveTheme = (typeof THEME_CLASSES)[number];

const getSystemPrefersDark = () => window.matchMedia('(prefers-color-scheme: dark)').matches;

export const resolveTheme = (theme: string): EffectiveTheme => {
  const id = (theme || 'cyberwords') as ThemeId;
  if (id === 'cyberwords' || id === 'gray' || id === 'light') return id;
  return getSystemPrefersDark() ? 'cyberwords' : 'light';
};

/**
 * Paint the theme class before React renders. The panel has a transparent
 * window behind it, so a frame without theme variables shows an invisible
 * surface; applying the class synchronously avoids that flash.
 */
export function applyThemeClass(theme: string, tint?: string): EffectiveTheme {
  const resolved = resolveTheme(theme);
  const root = window.document.documentElement;
  root.classList.remove(...THEME_CLASSES);
  root.classList.add(resolved);

  // The accent tint is written as inline variables so it wins over the face's
  // own `--primary`. Clearing them first matters: switching to the gray face
  // has no tint, and stale inline values would keep painting one.
  const variables = tintVars(tint, tintFaceOf(theme, resolved === 'cyberwords'));
  for (const name of ['--primary', '--primary-rgb', '--ring', '--primary-foreground']) {
    root.style.removeProperty(name);
  }
  if (variables) {
    for (const [name, value] of Object.entries(variables)) {
      root.style.setProperty(name, value);
    }
  }
  return resolved;
}

export function useTheme(theme: string, tint?: string): EffectiveTheme {
  const [effective, setEffective] = useState<EffectiveTheme>(() => resolveTheme(theme));

  useEffect(() => {
    const apply = () => setEffective(applyThemeClass(theme, tint));

    apply();

    if ((theme || 'cyberwords') === 'system') {
      const query = window.matchMedia('(prefers-color-scheme: dark)');
      query.addEventListener('change', apply);
      return () => query.removeEventListener('change', apply);
    }
    return undefined;
  }, [theme, tint]);

  return effective;
}
