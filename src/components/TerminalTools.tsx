import { useEffect, useState } from 'react';
import { Copy, X } from 'lucide-react';
import { pasteSnippet, useTerminalStatus } from '../lib/terminal-runtime';
import { useVaultData } from '../lib/ui-store';
export function TerminalTools({ terminalId }: { terminalId?: string }) {
  const snippets = useVaultData((s) => s.snippets);
  const status = useTerminalStatus((s) =>
    terminalId ? s.sessions[terminalId]?.status : undefined,
  );
  const [notice, setNotice] = useState<{ text: string; at: number } | null>(
    null,
  );
  const report = (text: string) => setNotice({ text, at: Date.now() });
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 3500);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => setNotice(null), [terminalId]);
  return (
    <aside className="terminal-tools-sidebar">
      <div className="terminal-tool-items">
        {snippets.map((item) => (
          <article key={item.id}>
            <strong title={item.name}>{item.name}</strong>
            <pre>{item.command}</pre>
            <div>
              <button
                onClick={() =>
                  void navigator.clipboard
                    .writeText(item.command)
                    .then(() => report('已复制'))
                    .catch((e) => report(String(e)))
                }
              >
                <Copy size={12} />
                复制
              </button>
              <button
                disabled={
                  !terminalId ||
                  !['connected', 'running'].includes(status ?? '')
                }
                onClick={() => {
                  try {
                    if (terminalId) pasteSnippet(terminalId, item.command);
                    report('已插入');
                  } catch (e) {
                    report(String(e));
                  }
                }}
              >
                插入
              </button>
            </div>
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
