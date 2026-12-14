import type { ReactNode } from 'react';
import { Grid2X2, List, Search } from 'lucide-react';
export function VaultToolbar({
  query,
  onQuery,
  onEnter,
  placeholder,
  actions,
}: {
  query: string;
  onEnter?: () => void;
  onQuery: (value: string) => void;
  placeholder: string;
  actions?: ReactNode;
}) {
  return (
    <header className="library-toolbar vault-toolbar">
      <label className="library-search">
        <Search size={16} aria-hidden="true" />
        <input
          aria-label={placeholder}
          placeholder={placeholder}
          value={query}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Enter') onEnter?.();
            if (e.key === 'Escape') onQuery('');
          }}
          onChange={(e) => onQuery(e.target.value)}
        />
      </label>
      <div className="vault-toolbar-actions">{actions}</div>
    </header>
  );
}

export function VaultViewSwitch({
  view,
  onChange,
  gridLabel,
  listLabel,
}: {
  view: 'grid' | 'list';
  onChange: (view: 'grid' | 'list') => void;
  gridLabel: string;
  listLabel: string;
}) {
  return (
    <div className="view-switch" role="group">
      <button
        type="button"
        aria-label={gridLabel}
        title={gridLabel}
        aria-pressed={view === 'grid'}
        onClick={() => onChange('grid')}
      >
        <Grid2X2 size={16} aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label={listLabel}
        title={listLabel}
        aria-pressed={view === 'list'}
        onClick={() => onChange('list')}
      >
        <List size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
