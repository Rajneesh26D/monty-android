import { BookOpen, Calculator, FileText, Home, Settings } from 'lucide-react';
import type { Area } from '../../shared/monty';

export type ShellTab = 'home' | 'english' | 'maths' | 'reading' | 'settings';

const items: ReadonlyArray<{
  id: ShellTab;
  label: string;
  Icon: typeof Home;
}> = [
  { id: 'home', label: 'Home', Icon: Home },
  { id: 'english', label: 'English', Icon: BookOpen },
  { id: 'maths', label: 'Maths', Icon: Calculator },
  { id: 'reading', label: 'Reading', Icon: FileText },
  { id: 'settings', label: 'Settings', Icon: Settings },
];

export function activeShellTab({
  settings,
  subject,
  area,
}: {
  settings: boolean;
  subject: 'english' | 'maths' | null;
  area: Area | null;
}): ShellTab {
  if (settings) return 'settings';
  if (area === 'reading') return 'reading';
  if (area === 'maths' || subject === 'maths') return 'maths';
  if (subject === 'english' || area === 'grammar' || area === 'vocab') return 'english';
  return 'home';
}

export function MobileNavBar({
  active,
  hidden = false,
  onSelect,
}: {
  active: ShellTab;
  hidden?: boolean;
  onSelect: (tab: ShellTab) => void;
}) {
  if (hidden) return null;
  return (
    <nav className="mobile-shell-nav" aria-label="Primary sections">
      {items.map(({ id, label, Icon }) => {
        const selected = active === id;
        return (
          <button
            key={id}
            type="button"
            className={'mobile-nav-item tappable ' + (selected ? 'is-active' : '')}
            aria-current={selected ? 'page' : undefined}
            onClick={() => onSelect(id)}
          >
            <span className="mobile-nav-pill">
              <Icon size={20} aria-hidden="true" />
            </span>
            <span className="mobile-nav-label">{label}</span>
          </button>
        );
      })}
    </nav>
  );
}
