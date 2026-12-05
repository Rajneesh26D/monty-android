import { setSystemAppearance } from './systemBars';
import { useSyncExternalStore } from 'react';
import {
  accents,
  surfaces,
  surfaceTokens,
  defaultThemePresetId,
  themePreset,
  themeVarMap,
  type Accent,
  type Surface,
  type ThemePresetId,
} from '../tokens';

export { accents, surfaces, type Accent, type Surface, type ThemePresetId };

export type Appearance = { surface: Surface; accent: Accent; theme: ThemePresetId };
export type LegacyAppearance = { mode: 'dark' | 'light'; color: string };

const storageKey = 'monty-appearance-v3';
const legacyStorageKey = 'monty-appearance-v2';
const defaultAppearance: Appearance = {
  surface: 'amoled',
  accent: 'blue',
  theme: defaultThemePresetId,
};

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
  const theme: ThemePresetId =
    typeof value.theme === 'string' && themePreset(value.theme)
      ? (value.theme as ThemePresetId)
      : defaultThemePresetId;
  if (
    value.surface &&
    surfaces.includes(value.surface) &&
    value.accent &&
    accents.includes(value.accent)
  ) {
    return { surface: value.surface, accent: value.accent, theme };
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
  return { surface, accent, theme };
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
  const activePreset =
    current.theme !== defaultThemePresetId ? themePreset(current.theme) : undefined;
  const surfaceMeta = surfaceTokens[current.surface];
  setSystemAppearance(
    activePreset ? activePreset.tokens.bg : surfaceMeta.bg,
    activePreset ? activePreset.mode === 'light' : current.surface === 'light',
  );
}

function apply() {
  const surfaceMeta = surfaceTokens[current.surface];
  const preset = themePreset(current.theme);
  const activePreset = current.theme !== defaultThemePresetId ? preset : undefined;
  const root = document.documentElement;
  root.dataset.surface = current.surface;
  root.dataset.accent = current.accent;
  root.dataset.mode = activePreset ? activePreset.mode : surfaceMeta.mode;
  root.dataset.theme = current.accent;
  root.dataset.themePreset = current.theme;
  root.style.colorScheme = activePreset ? activePreset.mode : surfaceMeta.mode;
  if (root.style && typeof root.style.setProperty === 'function') {
    for (const cssVar of Object.values(themeVarMap))
      if (typeof root.style.removeProperty === 'function') root.style.removeProperty(cssVar);
    if (activePreset) {
      for (const [key, cssVar] of Object.entries(themeVarMap))
        root.style.setProperty(cssVar, activePreset.tokens[key as keyof typeof themeVarMap]);
    }
  }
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
          theme: 'theme' in value && value.theme ? value.theme : defaultThemePresetId,
        }
      : { ...value, theme: 'theme' in value && value.theme ? value.theme : current.theme };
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

/** Applies a named palette and syncs the legacy surface/accent axes for older CSS. */
export function setTheme(theme: ThemePresetId) {
  const preset = themePreset(theme);
  if (!preset) return;
  current = { surface: preset.surface, accent: preset.accent, theme };
  try {
    localStorage.setItem(storageKey, JSON.stringify(current));
  } catch {
    /* Still apply for this session. */
  }
  apply();
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useAppearance = () => useSyncExternalStore(subscribe, () => current);
