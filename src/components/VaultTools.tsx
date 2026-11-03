import type { HostInventory } from '../lib/backend';
import { HostIcon, HostSummary } from './HostIdentity';
import { useState } from 'react';
import {
  Plus,
  Copy,
  Terminal,
  Search,
  FileClock,
  ChevronDown,
  ChevronRight,
  Clock3,
} from 'lucide-react';
import { useVaultData, type Snippet } from '../lib/ui-store';
import { useTerminalStatus, pasteSnippet } from '../lib/terminal-runtime';
import { useAppStore } from '../lib/store';
import { Modal } from './Modal';
import { Button } from './ui/button';
import { Select } from './ui/Select';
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
        <Select
          label="Snippet 目标终端"
          value={target}
          onChange={setTarget}
          options={terminals.map((t) => ({ value: t.id, label: t.title }))}
          placeholder="选择已连接终端"
        />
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
export function VaultLogs({ inventory }: { inventory?: HostInventory }) {
  const { logs } = useVaultData();
  const [filter, setFilter] = useState('');
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const names: Record<string, string> = {
    connecting: 'Connecting',
    connected: 'Connected',
    closed: 'Disconnected',
    running: 'Started',
    error: 'Failed',
    list: 'Browse directory',
  };
  const failed = (event: string) => /error|failed/.test(event);
  const rows = logs.filter((l) => {
    const host = inventory?.hosts.find((h) => h.id === l.target);
    return (
      (!filter || l.category === filter) &&
      [host?.name, host?.target, l.target, l.event, l.detail]
        .join(' ')
        .toLowerCase()
        .includes(query.toLowerCase())
    );
  });
  const duration = (ms?: number) =>
    ms === undefined
      ? '—'
      : ms < 1000
        ? '< 1s'
        : ms < 60000
          ? Math.floor(ms / 1000) + 's'
          : Math.floor(ms / 60000) +
            'm ' +
            Math.floor((ms % 60000) / 1000) +
            's';
  return (
    <div className="host-library vault-log-page">
      <div className="library-toolbar">
        <label className="library-search">
          <Search size={15} />
          <input
            aria-label="搜索日志"
            placeholder="Search connections, events, paths…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <Select
          label="日志类别"
          value={filter}
          onChange={setFilter}
          options={[
            { value: '', label: 'All events' },
            { value: 'terminal', label: 'Terminal' },
            { value: 'sftp', label: 'SFTP' },
            { value: 'config', label: 'Configuration' },
          ]}
        />
      </div>
      <div className="log-summary">
        <span>
          <FileClock size={14} />
          {logs.length} 个事件
        </span>
        <span>{logs.filter((l) => l.event === 'connected').length} 次连接</span>
        <span>{logs.filter((l) => failed(l.event)).length} 个异常</span>
        <small>最近 1000 条 · 仅状态与传输记录</small>
      </div>
      {rows.length ? (
        <div className="vault-log-table">
          <div className="log-table-header">
            <span>Date & time</span>
            <span>Host / Environment</span>
            <span>Event</span>
            <span>Duration</span>
            <span />
          </div>
          {rows.map((log) => {
            const host = inventory?.hosts.find((h) => h.id === log.target);
            const date = new Date(log.at);
            const open = expanded === log.id;
            return (
              <div
                className={'log-entry ' + (open ? 'expanded' : '')}
                key={log.id}
              >
                <button
                  className="log-table-row"
                  aria-expanded={open}
                  onClick={() => setExpanded(open ? null : log.id)}
                >
                  <span className="log-date">
                    <strong>
                      {date.toLocaleDateString(undefined, {
                        month: 'short',
                        day: '2-digit',
                        year: 'numeric',
                      })}
                    </strong>
                    <small>
                      {date.toLocaleTimeString(undefined, { hour12: false })}
                    </small>
                  </span>
                  <span className="log-host">
                    <span className="log-host-icon">
                      <HostIcon host={host} local={!host} size={21} />
                    </span>
                    <span>
                      <strong>
                        {host?.name ??
                          (log.operation === 'local'
                            ? 'Local Terminal'
                            : log.operation === 'keygen'
                              ? 'SSH Key Generation'
                              : log.operation === 'wsl'
                                ? 'WSL'
                                : log.target)}
                      </strong>
                      {host ? (
                        <HostSummary host={host} />
                      ) : (
                        <small>{log.operation || log.category}</small>
                      )}
                    </span>
                  </span>
                  <span
                    className={
                      'log-event ' +
                      (failed(log.event)
                        ? 'failed'
                        : log.event === 'connected'
                          ? 'connected'
                          : '')
                    }
                  >
                    <i />
                    <span>
                      <strong>{names[log.event] ?? log.event}</strong>
                      <small>{log.category.toUpperCase()}</small>
                    </span>
                  </span>
                  <span className="log-duration">
                    <Clock3 size={12} />
                    {duration(log.durationMs)}
                  </span>
                  {open ? (
                    <ChevronDown size={14} />
                  ) : (
                    <ChevronRight size={14} />
                  )}
                </button>
                {open && (
                  <div className="log-entry-details">
                    <dl>
                      <div>
                        <dt>Session</dt>
                        <dd>{log.sessionId ?? '—'}</dd>
                      </div>
                      <div>
                        <dt>Directory</dt>
                        <dd>{log.directory ?? '—'}</dd>
                      </div>
                      <div>
                        <dt>Details</dt>
                        <dd>{log.detail ?? '此事件没有额外详情'}</dd>
                      </div>
                    </dl>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="vault-empty-state">
          <FileClock size={30} />
          <h2>{logs.length ? '没有匹配的事件' : '暂无连接记录'}</h2>
          <p>连接状态和 SFTP 操作会记录在这里。</p>
        </div>
      )}
    </div>
  );
}
