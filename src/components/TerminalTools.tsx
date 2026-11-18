import { t, ui } from '../lib/i18n';
import { HostOptionFrame } from './HostOptionsPage';
import { snippetFields } from '../lib/ui-format';
import { useEffect, useState } from 'react';
import { Braces, Search, X } from 'lucide-react';
import {
  pasteSnippet,
  runSnippet,
  useTerminalStatus,
} from '../lib/terminal-runtime';
import { useVaultData } from '../lib/ui-store';
export function TerminalTools({
  terminalId,
  onDirty,
}: {
  terminalId?: string;
  onDirty?: (dirty: boolean) => void;
}) {
  const data = useVaultData();
  const status = useTerminalStatus((s) =>
    terminalId ? s.sessions[terminalId]?.status : undefined,
  );
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState(false);
  const [draft, setDraft] = useState<{
    description: string;
    command: string;
  } | null>(null);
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
  useEffect(() => {
    onDirty?.(!!draft && (!!draft.description || !!draft.command));
    return () => onDirty?.(false);
  }, [draft, onDirty]);
  if (draft) {
    const value = snippetFields(draft.description, draft.command);
    return (
      <aside className="terminal-tools-sidebar snippet-sidebar">
        <HostOptionFrame
          title={ui('New Snippet', '新建命令片段')}
          source="Snippets"
          dirty={!!draft.description || !!draft.command}
          valid={!!value}
          onDirty={() => {}}
          onBack={() => setDraft(null)}
          onSave={() => {
            if (value) {
              data.save({ id: crypto.randomUUID(), ...value });
              setDraft(null);
            }
          }}
        >
          <section className="property-section">
            <input
              aria-label={ui('Description', '描述')}
              placeholder={
                draft.command.trim().split(/\r?\n/)[0] || 'Description'
              }
              value={draft.description}
              onChange={(e) =>
                setDraft({ ...draft, description: e.target.value })
              }
            />
          </section>
          <section className="property-section">
            <h3>{ui('Script', '脚本')}</h3>
            <textarea
              aria-label={ui('Script', '脚本')}
              placeholder={ui('Script', '脚本')}
              rows={12}
              value={draft.command}
              onChange={(e) => setDraft({ ...draft, command: e.target.value })}
            />
          </section>
        </HostOptionFrame>
      </aside>
    );
  }
  return (
    <aside className="terminal-tools-sidebar snippet-sidebar">
      <div className={'snippet-toolbar ' + (search ? 'searching' : '')}>
        {search ? (
          <>
            <input
              className="snippet-search"
              aria-label={ui('Search snippets', '搜索命令片段')}
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={ui('Search', '搜索')}
            />
            <button
              aria-label={ui('Close search', '关闭搜索')}
              onClick={() => {
                setSearch(false);
                setQuery('');
              }}
            >
              <X size={15} />
            </button>
          </>
        ) : (
          <>
            <button onClick={() => setDraft({ description: '', command: '' })}>
              <Braces size={14} />
              New Snippet
            </button>
            <button
              aria-label={ui('Search snippets', '搜索命令片段')}
              onClick={() => setSearch(true)}
            >
              <Search size={16} />
            </button>
          </>
        )}
      </div>
      <div className="terminal-tool-items">
        {data.snippets
          .filter((s) =>
            (s.name + ' ' + (s.description ?? '') + ' ' + s.command)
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
          <button aria-label={t('关闭提示')} onClick={() => setNotice(null)}>
            <X size={13} />
          </button>
        </div>
      )}
    </aside>
  );
}
