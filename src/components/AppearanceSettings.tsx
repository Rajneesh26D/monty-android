import { Check, Moon, Smartphone, Sun } from 'lucide-react';
import {
  accents,
  setAccent,
  setSurface,
  setTheme,
  surfaces,
  useAppearance,
  type Accent,
  type Surface,
} from '../services/appearance';
import { themePresets } from '../tokens';

const surfaceLabels: Record<Surface, string> = {
  amoled: 'AMOLED',
  obsidian: 'Obsidian',
  light: 'Light',
};

const accentLabels: Record<Accent, string> = {
  blue: 'Blue',
  ruby: 'Ruby',
  violet: 'Violet',
  teal: 'Teal',
  amber: 'Amber',
  rose: 'Rose',
};

export function AppearanceSettings() {
  const appearance = useAppearance();
  const preset = themePresets.find((item) => item.id === appearance.theme);
  return (
    <section className="panel appearance-panel">
      <div className="appearance-header">
        <h2>Appearance</h2>
        <span className="appearance-current-pill">
          {appearance.surface === 'light' ? <Sun size={14} /> : <Moon size={14} />}
          {preset && preset.id !== 'default'
            ? preset.name
            : `${surfaceLabels[appearance.surface]} · ${accentLabels[appearance.accent]}`}
        </span>
      </div>

      <div className="theme-group">
        <h3>Themes</h3>
        <div className="theme-preset-grid" role="group" aria-label="Named themes">
          {themePresets.map((item) => {
            const selected = appearance.theme === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-theme-preset={item.id}
                aria-pressed={selected}
                className={'theme-preset' + (selected ? ' selected' : '')}
                onClick={() => setTheme(item.id)}
              >
                <span className="theme-preset-swatches" aria-hidden="true">
                  {item.swatches.map((color) => (
                    <i key={color} style={{ background: color }} />
                  ))}
                </span>
                <span className="theme-preset-name">
                  {item.name}
                  {selected && <Check size={13} strokeWidth={3} aria-hidden="true" />}
                </span>
                <small>{item.description}</small>
              </button>
            );
          })}
        </div>
      </div>

      <div className="theme-group">
        <h3>Surface</h3>
        <div className="surface-options" role="group" aria-label="Surface theme">
          {surfaces.map((surface) => {
            const selected = appearance.surface === surface;
            return (
              <button
                key={surface}
                type="button"
                data-surface-option={surface}
                aria-pressed={selected}
                className={selected ? 'selected' : ''}
                onClick={() => setSurface(surface)}
              >
                {surface === 'light' ? (
                  <Sun size={16} aria-hidden="true" />
                ) : surface === 'amoled' ? (
                  <Smartphone size={16} aria-hidden="true" />
                ) : (
                  <Moon size={16} aria-hidden="true" />
                )}
                <span>{surfaceLabels[surface]}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="theme-group">
        <h3>Accent</h3>
        <div className="theme-options" role="group" aria-label="Accent color">
          {accents.map((accent) => {
            const selected = appearance.accent === accent;
            const label = accentLabels[accent];
            return (
              <button
                key={accent}
                type="button"
                data-swatch={accent}
                aria-label={label + ' accent'}
                aria-pressed={selected}
                className={selected ? 'selected' : ''}
                onClick={() => setAccent(accent)}
              >
                <span className="theme-swatch">
                  {selected && <Check size={14} strokeWidth={3} aria-hidden="true" />}
                </span>
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="appearance-preview" aria-label="Theme live preview">
        <span className="appearance-preview-eyebrow">Live preview</span>
        <div className="appearance-preview-card">
          <strong>Resilient</strong>
          <span className="appearance-preview-hindi" lang="hi">
            कठिनाइयों से जल्दी उबरने में सक्षम
          </span>
          <div className="appearance-preview-options">
            <div className="appearance-preview-option is-selected">
              <span className="option-letter">A</span>
              <span>Selected option</span>
              <Check className="mcq-option-check" size={16} strokeWidth={3} aria-hidden="true" />
            </div>
            <div className="appearance-preview-option">
              <span className="option-letter">B</span>
              <span>Unselected option</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
