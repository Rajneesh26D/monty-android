import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  accents,
  darkAccentTokens,
  lightAccentTokens,
  surfaces,
  surfaceTokens,
} from '../src/tokens';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function luminance([r, g, b]: [number, number, number]): number {
  const linear = [r, g, b].map((channel) => {
    const v = channel / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastRatio(hexA: string, hexB: string): number {
  const lumA = luminance(hexToRgb(hexA));
  const lumB = luminance(hexToRgb(hexB));
  return (Math.max(lumA, lumB) + 0.05) / (Math.min(lumA, lumB) + 0.05);
}

describe('Surface x Accent WCAG token contrast', () => {
  for (const surface of surfaces) {
    const s = surfaceTokens[surface];
    for (const accent of accents) {
      const a =
        s.mode === 'light'
          ? lightAccentTokens[accent]
          : {
              ...darkAccentTokens[accent],
              accentSoft: darkAccentTokens[accent].accentSoft[surface as 'amoled' | 'obsidian'],
            };

      it(`${surface} + ${accent} satisfies all WCAG contrast thresholds`, () => {
        expect(contrastRatio(s.text, s.surface1)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(s.textMuted, s.surface1)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(a.accent, s.surface1)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(a.onAccent, a.accentSolid)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(a.onAccent, a.accentHover)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(a.accent, s.bg)).toBeGreaterThanOrEqual(3);
        expect(contrastRatio(s.text, a.accentSoft)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(a.accent, a.accentSoft)).toBeGreaterThanOrEqual(4.5);
      });
    }
  }

  it('mobile CSS avoids color-mix() and backdrop-filter for older Android WebViews', () => {
    const tokensCss = readFileSync(new URL('../src/tokens.css', import.meta.url), 'utf8');
    const mobileCss = readFileSync(new URL('../src/mobile-design.css', import.meta.url), 'utf8');
    const materialCss = readFileSync(new URL('../src/material.css', import.meta.url), 'utf8');
    expect(tokensCss).not.toMatch(/color-mix\(/i);
    expect(tokensCss).not.toMatch(/backdrop-filter/i);
    expect(mobileCss).not.toMatch(/color-mix\(/i);
    expect(mobileCss).not.toMatch(/backdrop-filter/i);
    expect(materialCss).not.toMatch(/color-mix\(/i);
    expect(materialCss).not.toMatch(/backdrop-filter/i);
  });
});
