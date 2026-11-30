import { setSystemAppearance } from './systemBars';
import { useSyncExternalStore } from 'react';
import {
  accents,
  surfaces,
  surfaceTokens,
  type Accent,
  type Surface,
} from '../tokens';

export { accents, surfaces, type Accent, type Surface };

export type Appearance = { surface: Surface; accent: Accent };
export type LegacyAppearance = { mode: 'dark' | 'light'; color: string };

const storageKey = 'monty-appearance-v3';
const legacyStorageKey = 'monty-appearance-v2';
const defaultAppearance: Appearance = { surface: 'amoled', accent: 'blue' };

let current: Appearance = defaultAppearance;
const listeners = new Set<() => void>();

const legacyAccentMap: Record<string, Accent> = {
  amoled: 'blue',
  black: 'blue',
  youtube: 'ruby',
  red: 'ruby',
  yellow: 'amber',
  violet: 'violet',
  pink: 'rose',
  teal: 'teal',
  blue: 'blue',
  ruby: 'ruby',
  amber: 'amber',
  rose: 'rose',
};

export function normalizeAppearance(
  value: Partial<Appearance & LegacyAppearance> | null | undefined,
): Appearance {
  if (!value || typeof value !== 'object') return defaultAppearance;
  if (
    value.surface &&
    surfaces.includes(value.surface) &&
    value.accent &&
    accents.includes(value.accent)
  ) {
    return { surface: value.surface, accent: value.accent };
  }
  const surface: Surface =
    value.surface && surfaces.includes(value.surface)
      ? value.surface
      : value.mode === 'light'
        ? 'light'
        : value.color === 'black' || value.color === 'youtube'
          ? 'obsidian'
          : value.color === 'amoled'
            ? 'amoled'
            : 'obsidian';
  const accent: Accent =
    (value.accent && accents.includes(value.accent) ? value.accent : undefined) ??
    (value.color ? legacyAccentMap[value.color] : undefined) ??
    'blue';
  return { surface, accent };
}

function read(): Appearance {
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) return normalizeAppearance(JSON.parse(raw));
    const legacyRaw = localStorage.getItem(legacyStorageKey);
    if (legacyRaw) return normalizeAppearance(JSON.parse(legacyRaw));
  } catch {
    /* Keep default when storage is unavailable or invalid. */
  }
  return defaultAppearance;
}

export function applySystemAppearance() {
  const surfaceMeta = surfaceTokens[current.surface];
  setSystemAppearance(surfaceMeta.bg, current.surface === 'light');
}

function apply() {
  const surfaceMeta = surfaceTokens[current.surface];
  document.documentElement.dataset.surface = current.surface;
  document.documentElement.dataset.accent = current.accent;
  document.documentElement.dataset.mode = surfaceMeta.mode;
  document.documentElement.dataset.theme = current.accent;
  document.documentElement.style.colorScheme = surfaceMeta.mode;
  applySystemAppearance();
}

export function initializeAppearance() {
  current = read();
  apply();
  window.addEventListener('storage', (event) => {
    if (event.key !== storageKey && event.key !== legacyStorageKey && event.key !== null) return;
    current = read();
    apply();
    listeners.forEach((listener) => listener());
  });
}

export function setAppearance(value: Appearance | LegacyAppearance | Partial<Appearance>) {
  const merged =
    'surface' in value || 'accent' in value
      ? {
          surface: value.surface ?? current.surface,
          accent: value.accent ?? current.accent,
        }
      : value;
  current = normalizeAppearance(merged);
  try {
    localStorage.setItem(storageKey, JSON.stringify(current));
  } catch {
    /* Still apply for this session. */
  }
  apply();
  listeners.forEach((listener) => listener());
}

export function setSurface(surface: Surface) {
  setAppearance({ surface, accent: current.accent });
}

export function setAccent(accent: Accent) {
  setAppearance({ surface: current.surface, accent });
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useAppearance = () => useSyncExternalStore(subscribe, () => current);
