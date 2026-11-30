import type { ComponentType } from 'react';

export interface FolderNavItem<T extends string = string> {
  key: T;
  label: string;
  icon: ComponentType<{ size?: number }>;
  count?: number;
  active: boolean;
}

/**
 * Shared folder-level pill navigation bar with optional item counts.
 * Preserves `aria-label={item.label}` so screen readers and tests see exact tab names.
 */
export function FolderNav<T extends string>({
  items,
  onSelect,
}: {
  items: readonly FolderNavItem<T>[];
  onSelect: (key: T) => void;
}) {
  return (
    <nav className="folder-nav" aria-label="Folder navigation">
      {items.map(({ key, label, icon: Icon, count, active }) => (
        <button
          key={key}
          type="button"
          aria-label={label}
          aria-current={active ? 'page' : undefined}
          className={'folder-tab-button ' + (active ? 'active' : '')}
          onClick={() => onSelect(key)}
        >
          <span className="folder-tab-icon" aria-hidden="true">
            <Icon size={18} />
            {typeof count === 'number' && count > 0 && (
              <span className="folder-tab-count">{count > 99 ? '99+' : count}</span>
            )}
          </span>
          <span>{label}</span>
        </button>
      ))}
    </nav>
  );
}
