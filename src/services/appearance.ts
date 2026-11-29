import { setSystemAppearance } from './systemBars';
import { useSyncExternalStore } from 'react';

export const themeColors = [
  'amoled',
  'black',
  'youtube',
  'red',
  'yellow',
  'violet',
  'pink',
  'teal',
] as const;
export type ThemeColor = (typeof themeColors)[number];
export type Appearance = { mode: 'dark' | 'light'; color: ThemeColor };
export const darkOnlyThemes: readonly ThemeColor[] = ['amoled', 'black', 'youtube'];
const key = 'monty-appearance-v2';
const defaultAppearance: Appearance = { mode: 'dark', color: 'amoled' };
let current: Appearance = defaultAppearance;
const listeners = new Set<() => void>();
function normalize(value: Appearance): Appearance {
  return darkOnlyThemes.includes(value.color) && value.mode === 'light'
    ? { ...value, mode: 'dark' }
    : value;
}
function read(): Appearance {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (value && ['dark', 'light'].includes(value.mode) && themeColors.includes(value.color))
      return normalize(value);
  } catch {
    /* Keep the default when storage is unavailable or invalid. */
  }
  return defaultAppearance;
}
const systemBarColors: Record<string, string> = {
  'dark:amoled': '#000000',
  'dark:black': '#090909',
  'dark:youtube': '#0f0f0f',
  'dark:red': '#171115',
  'dark:violet': '#0b0d17',
  'dark:yellow': '#0b0d17',
  'dark:pink': '#0b0d17',
  'dark:teal': '#0b0d17',
  'light:red': '#f9f2f3',
};
function apply() {
  document.documentElement.dataset.mode = current.mode;
  document.documentElement.dataset.theme = current.color;
  document.documentElement.style.colorScheme = current.mode;
  const barColor =
    systemBarColors[`${current.mode}:${current.color}`] ??
    (current.mode === 'dark' ? '#0b0d17' : '#eef0f7');
  setSystemAppearance(barColor, current.mode === 'light');
}
export function initializeAppearance() {
  current = read();
  apply();
  window.addEventListener('storage', (event) => {
    if (event.key !== key && event.key !== null) return;
    current = read();
    apply();
    listeners.forEach((listener) => listener());
  });
}
export function setAppearance(value: Appearance) {
  current = normalize(value);
  try {
    localStorage.setItem(key, JSON.stringify(current));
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
