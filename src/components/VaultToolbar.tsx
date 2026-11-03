import type { ReactNode } from 'react';
import { Search } from 'lucide-react';
export function VaultToolbar({
  query,
  onQuery,
  placeholder,
  actions,
}: {
  query: string;
  onQuery: (value: string) => void;
  placeholder: string;
  actions?: ReactNode;
}) {
  return (
    <header className="library-toolbar vault-toolbar">
      <label className="library-search">
        <Search size={15} />
        <input
          aria-label={placeholder}
          placeholder={placeholder}
          value={query}
          onChange={(e) => onQuery(e.target.value)}
        />
      </label>
      <div className="vault-toolbar-actions">{actions}</div>
    </header>
  );
}
