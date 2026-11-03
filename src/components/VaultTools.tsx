import { VaultToolbar } from './VaultToolbar';
import type { HostInventory } from '../lib/backend';
import { HostIcon, HostSummary } from './HostIdentity';
import { useState } from 'react';
import { FileClock, ChevronDown, ChevronRight, Clock3 } from 'lucide-react';
import { useVaultData } from '../lib/ui-store';
import { Select } from './ui/Select';
export { Snippets } from './Snippets';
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
    <div className="host-library vault-library-page vault-log-page">
      <VaultToolbar
        query={query}
        onQuery={setQuery}
        placeholder="Search logs"
        actions={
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
        }
      />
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
