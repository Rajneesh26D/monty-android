import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import {
  initializeAppearance,
  setAccent,
  setTheme,
} from '../src/services/appearance';
import { themePresets, themeVarMap } from '../src/tokens';

let values: Map<string, string>;
let root: {
  dataset: Record<string, string>;
  style: Record<string, unknown> & {
    setProperty: (key: string, value: string) => void;
    removeProperty: (key: string) => void;
  };
};

beforeEach(() => {
  values = new Map();
  const properties = new Map<string, string>();
  root = {
    dataset: {},
    style: {
      colorScheme: '',
      setProperty: (key: string, value: string) => properties.set(key, value),
      removeProperty: (key: string) => properties.delete(key),
      getPropertyValue: (key: string) => properties.get(key) ?? '',
    },
  };
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  });
  vi.stubGlobal('document', {
    documentElement: root,
    querySelector: () => ({ setAttribute: vi.fn() }),
  });
  vi.stubGlobal('window', { addEventListener: vi.fn() });
});

afterEach(() => vi.unstubAllGlobals());

function luminance(hex: string): number {
  const clean = hex.replace('#', '');
  const parts = clean.match(/.{2}/g)!.map((n) => parseInt(n, 16) / 255);
  const [r, g, b] = parts.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const la = luminance(a),
    lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

describe('named theme presets', () => {
  it('exposes all requested theme names', () => {
    const names = themePresets.map((preset) => preset.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'Default',
        'Dynamic',
        'Catppuccin',
        'Aurora',
        'Cotton Candy',
        'Doom',
        'Green Apple',
        'Gruvbox',
        'Sunset',
        'Ocean',
        'Forest',
        'Rose',
      ]),
    );
  });

  it('applies a preset palette and persists it', () => {
    initializeAppearance();
    setTheme('ocean');
    expect(root.dataset.themePreset).toBe('ocean');
    expect(root.dataset.surface).toBe('obsidian');
    expect(root.dataset.accent).toBe('blue');
    const ocean = themePresets.find((preset) => preset.id === 'ocean')!;
    expect(root.style.getPropertyValue(themeVarMap.bg)).toBe(ocean.tokens.bg);
    expect(root.style.getPropertyValue(themeVarMap.accent)).toBe(ocean.tokens.accent);
    expect(JSON.parse(values.get('monty-appearance-v3')!)).toMatchObject({
      theme: 'ocean',
      surface: 'obsidian',
      accent: 'blue',
    });
  });

  it('returns to the custom look when a surface or accent is chosen', () => {
    setTheme('catppuccin');
    setAccent('teal');
    expect(root.dataset.themePreset).toBe('default');
    expect(root.style.getPropertyValue(themeVarMap.bg)).toBe('');
  });

  it('keeps every preset readable', () => {
    for (const preset of themePresets) {
      const tokens = preset.tokens;
      expect(contrast(tokens.text, tokens.surface1), preset.name).toBeGreaterThanOrEqual(4.5);
      expect(contrast(tokens.textMuted, tokens.surface1), preset.name).toBeGreaterThanOrEqual(4.5);
      expect(contrast(tokens.accent, tokens.surface1), preset.name).toBeGreaterThanOrEqual(4.5);
      expect(contrast(tokens.onAccent, tokens.accentSolid), preset.name).toBeGreaterThanOrEqual(
        4.5,
      );
    }
  });
});
