import { useEffect, useState } from 'react';
import { Braces, Search, X, Check } from 'lucide-react';
import {
  pasteSnippet,
  runSnippet,
  useTerminalStatus,
} from '../lib/terminal-runtime';
import { useVaultData } from '../lib/ui-store';
export function TerminalTools({ terminalId }: { terminalId?: string }) {
  const data = useVaultData();
  const status = useTerminalStatus((s) =>
    terminalId ? s.sessions[terminalId]?.status : undefined,
  );
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState(false);
  const [draft, setDraft] = useState<{ name: string; command: string } | null>(
    null,
  );
  const [notice, setNotice] = useState<{ text: string; at: number } | null>(
    null,
  );
  const [busy, setBusy] = useState<string>();
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 3500);
    return () => clearTimeout(t);
  }, [notice]);
  useEffect(() => setNotice(null), [terminalId]);
  const ready = !!terminalId && ['connected', 'running'].includes(status ?? '');
  return (
    <aside className="terminal-tools-sidebar snippet-sidebar">
      <div className="snippet-toolbar">
        <button onClick={() => setDraft({ name: '', command: '' })}>
          <Braces size={14} />
          New Snippet
        </button>
        <button
          aria-label="Search snippets"
          onClick={() => setSearch((v) => !v)}
        >
          <Search size={16} />
        </button>
      </div>
      {search && (
        <input
          className="snippet-search"
          aria-label="Search snippets"
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search"
        />
      )}
      {draft && (
        <div className="snippet-inline-editor">
          <input
            aria-label="Snippet name"
            placeholder="Name"
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
          <textarea
            aria-label="Snippet command"
            placeholder="Command"
            value={draft.command}
            onChange={(e) => setDraft({ ...draft, command: e.target.value })}
          />
          <div>
            <button aria-label="Cancel snippet" onClick={() => setDraft(null)}>
              <X size={14} />
            </button>
            <button
              aria-label="Save snippet"
              disabled={!draft.name.trim() || !draft.command.trim()}
              onClick={() => {
                data.save({
                  id: crypto.randomUUID(),
                  name: draft.name.trim(),
                  command: draft.command,
                });
                setDraft(null);
              }}
            >
              <Check size={14} />
            </button>
          </div>
        </div>
      )}
      <div className="terminal-tool-items">
        {data.snippets
          .filter((s) =>
            (s.name + ' ' + s.command)
              .toLowerCase()
              .includes(query.toLowerCase()),
          )
          .map((item) => (
            <article className="snippet-row" key={item.id}>
              <div className="snippet-row-top">
                <Braces size={13} />
                <strong>{item.name}</strong>
                <div className="snippet-row-actions">
                  <button
                    disabled={!ready || !!busy}
                    onClick={async () => {
                      if (!terminalId) return;
                      setBusy(item.id);
                      try {
                        await runSnippet(terminalId, item.command);
                      } catch (e) {
                        setNotice({ text: String(e), at: Date.now() });
                      } finally {
                        setBusy(undefined);
                      }
                    }}
                  >
                    Run
                  </button>
                  <button
                    disabled={!ready || !!busy}
                    onClick={() => {
                      try {
                        if (terminalId) pasteSnippet(terminalId, item.command);
                      } catch (e) {
                        setNotice({ text: String(e), at: Date.now() });
                      }
                    }}
                  >
                    Paste
                  </button>
                </div>
              </div>
              <pre title={item.command}>{item.command}</pre>
            </article>
          ))}
      </div>
      {notice && (
        <div className="snippet-notice" role="status">
          <span>{notice.text}</span>
          <button aria-label="关闭提示" onClick={() => setNotice(null)}>
            <X size={13} />
          </button>
        </div>
      )}
    </aside>
  );
}
