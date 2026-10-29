import { useState } from 'react';
import { Plus, Copy, Terminal } from 'lucide-react';
import { useVaultData, type Snippet } from '../lib/ui-store';
import { useTerminalStatus, pasteSnippet } from '../lib/terminal-runtime';
import { useAppStore } from '../lib/store';
import { Modal } from './Modal';
import { Button } from './ui/button';
export function Snippets({ onSelect }: { onSelect: (id: string) => void }) {
  const data = useVaultData(),
    store = useAppStore(),
    statuses = useTerminalStatus((s) => s.sessions);
  const [editing, setEditing] = useState<Snippet | null>(null),
    [target, setTarget] = useState(''),
    [error, setError] = useState('');
  const terminals = Object.values(store.layouts)
    .flatMap((l) => l.tabs)
    .filter(
      (t) =>
        t.kind === 'terminal' &&
        ['connected', 'running'].includes(statuses[t.id]?.status),
    );
  return (
    <div className="host-library">
      <header className="library-heading">
        <h1>Snippets</h1>
        <Button
          size="sm"
          onClick={() =>
            setEditing({ id: crypto.randomUUID(), name: '', command: '' })
          }
        >
          <Plus size={14} />
          新建 Snippet
        </Button>
      </header>
      <div className="library-toolbar">
        <select
          aria-label="Snippet 目标终端"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
        >
          <option value="">选择已连接终端</option>
          {terminals.map((t) => (
            <option value={t.id} key={t.id}>
              {t.title}
            </option>
          ))}
        </select>
      </div>
      <div className="snippet-grid">
        {data.snippets.map((snippet) => (
          <article className="snippet-card" key={snippet.id}>
            <button
              className="snippet-name"
              onClick={() => setEditing({ ...snippet })}
            >
              {snippet.name}
            </button>
            <pre>{snippet.command}</pre>
            <footer>
              <button
                onClick={() =>
                  void navigator.clipboard
                    .writeText(snippet.command)
                    .catch((e) => setError(String(e)))
                }
              >
                <Copy size={12} />
                复制
              </button>
              <button
                disabled={!target || !terminals.some((t) => t.id === target)}
                onClick={() => {
                  try {
                    pasteSnippet(target, snippet.command);
                    onSelect(target);
                  } catch (e) {
                    setError(String(e));
                  }
                }}
              >
                <Terminal size={12} />
                插入终端
              </button>
            </footer>
          </article>
        ))}
      </div>
      {!data.snippets.length && (
        <div className="quiet-empty">保存常用命令，按需插入终端</div>
      )}
      {error && <div className="inline-error">{error}</div>}
      <Modal
        title="Snippet"
        description="片段按原文发送到所选终端；多行片段可能直接执行。"
        open={!!editing}
        onClose={() => setEditing(null)}
      >
        {editing && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              data.save(editing);
              setEditing(null);
            }}
          >
            <label className="form-field">
              名称
              <input
                required
                value={editing.name}
                onChange={(e) =>
                  setEditing({ ...editing, name: e.target.value })
                }
              />
            </label>
            <label className="form-field">
              命令
              <textarea
                required
                value={editing.command}
                onChange={(e) =>
                  setEditing({ ...editing, command: e.target.value })
                }
              />
            </label>
            <div className="dialog-actions">
              <Button type="submit">保存</Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
export function VaultLogs() {
  const { logs } = useVaultData();
  const [filter, setFilter] = useState('');
  return (
    <div className="host-library">
      <header className="library-heading">
        <h1>Logs</h1>
        <span className="muted">连接与 SFTP 事件 · 最近 1000 条</span>
      </header>
      <div className="library-toolbar">
        <select
          aria-label="日志类别"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="">全部事件</option>
          <option value="terminal">终端</option>
          <option value="sftp">SFTP</option>
          <option value="config">配置</option>
        </select>
      </div>
      <div className="event-log">
        {logs
          .filter((l) => !filter || l.category === filter)
          .map((log) => (
            <div key={log.id}>
              <time>{new Date(log.at).toLocaleString()}</time>
              <span
                className={`log-kind ${log.event.includes('error') || log.event.includes('failed') ? 'error' : ''}`}
              >
                {log.category}
              </span>
              <strong>{log.event}</strong>
              <span title={log.target}>{log.target}</span>
              <small>{log.detail}</small>
            </div>
          ))}
      </div>
      {!logs.length && <div className="quiet-empty">暂无事件</div>}
    </div>
  );
}
