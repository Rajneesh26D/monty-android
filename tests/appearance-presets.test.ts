import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import {
  accents,
  initializeAppearance,
  setAccent,
  setAppearance,
  setSurface,
  surfaces,
} from '../src/services/appearance';

let values: Map<string, string>;
let root: any;

beforeEach(() => {
  values = new Map();
  root = { dataset: {}, style: {} };
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, v: string) => values.set(k, v),
  });
  vi.stubGlobal('document', {
    documentElement: root,
    querySelector: () => ({ setAttribute: vi.fn() }),
  });
  vi.stubGlobal('window', { addEventListener: vi.fn() });
});

afterEach(() => vi.unstubAllGlobals());

it('defaults to AMOLED + Blue without touching library data', () => {
  values.set('monty-appearance-v1', JSON.stringify({ mode: 'light', color: 'red' }));
  values.set('study-data', 'keep');
  initializeAppearance();
  expect(root.dataset).toMatchObject({ surface: 'amoled', accent: 'blue', mode: 'dark' });
  expect(values.get('study-data')).toBe('keep');
});

it('migrates legacy monty-appearance-v2 values into surface and accent axes', () => {
  values.set('monty-appearance-v2', JSON.stringify({ mode: 'light', color: 'red' }));
  initializeAppearance();
  expect(root.dataset).toMatchObject({ surface: 'light', accent: 'ruby', mode: 'light' });
});

it.each(surfaces)('persists and restores surface %s independently of accent', (surface) => {
  setAccent('teal');
  setSurface(surface);
  initializeAppearance();
  expect(root.dataset.surface).toBe(surface);
  expect(root.dataset.accent).toBe('teal');
});

it.each(accents)('persists and restores accent %s independently of surface', (accent) => {
  setAppearance({ surface: 'obsidian', accent });
  initializeAppearance();
  expect(root.dataset).toMatchObject({ surface: 'obsidian', accent, mode: 'dark' });
});
