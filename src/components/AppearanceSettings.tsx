import { Check, Moon, Sun } from 'lucide-react';
import { darkOnlyThemes, setAppearance, themeColors, useAppearance } from '../services/appearance';

const themeLabels: Record<(typeof themeColors)[number], string> = {
  amoled: 'AMOLED Black',
  black: 'Obsidian',
  youtube: 'Crimson Dark',
  violet: 'Electric Violet',
  teal: 'Cyber Teal',
  red: 'Ruby',
  yellow: 'Amber Gold',
  pink: 'Rose',
};

export function AppearanceSettings() {
  const appearance = useAppearance();
  return (
    <section className="panel appearance-panel">
      <div className="appearance-header">
        <h2>Appearance</h2>
        <span className="appearance-current-pill">
          {appearance.mode === 'dark' ? <Moon size={14} /> : <Sun size={14} />}
          {themeLabels[appearance.color]} · {appearance.mode}
        </span>
      </div>
      {(['dark', 'light'] as const).map((mode) => (
        <div className="theme-group" key={mode}>
          <h3>{mode === 'dark' ? 'Dark themes (Recommended)' : 'Light themes'}</h3>
          <div className="theme-options" role="group" aria-label={mode + ' themes'}>
            {themeColors
              .filter((color) => mode === 'dark' || !darkOnlyThemes.includes(color))
              .map((color) => {
                const classicName =
                  color === 'amoled'
                    ? 'AMOLED'
                    : color === 'youtube'
                      ? 'YouTube'
                      : color[0].toUpperCase() + color.slice(1);
                const name = themeLabels[color];
                const selected = appearance.color === color && appearance.mode === mode;
                return (
                  <button
                    key={color}
                    data-swatch={color}
                    data-swatch-mode={mode}
                    aria-label={classicName + ' ' + mode}
                    aria-pressed={selected}
                    className={selected ? 'selected' : ''}
                    onClick={() => setAppearance({ color, mode })}
                  >
                    <span className="theme-swatch">{selected && <Check size={16} />}</span>
                    <span>{name}</span>
                  </button>
                );
              })}
          </div>
        </div>
      ))}
    </section>
  );
}
