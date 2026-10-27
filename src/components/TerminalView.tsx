import { useEffect, useRef } from 'react';
import { Power, RotateCw } from 'lucide-react';
import { desktop, type Host } from '../lib/backend';
import {
  attachTerminal,
  disconnectTerminal,
  hasTerminal,
  queueTerminal,
  useTerminalStatus,
} from '../lib/terminal-runtime';
import type { WorkTab } from '../lib/store';
import { Button } from './ui/button';
export function TerminalView({
  tab,
  host,
  visible,
  onBind,
}: {
  tab: WorkTab;
  host?: Host;
  visible: boolean;
  onBind: (id: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const status = useTerminalStatus((s) => s.sessions[tab.id]);
  const initialized = hasTerminal(tab.id);
  const running =
    !!status && ['connecting', 'connected', 'running'].includes(status.status);
  useEffect(() => {
    if (initialized && visible && ref.current)
      return attachTerminal(tab.id, ref.current);
  }, [tab.id, initialized, visible]);
  const connect = () => {
    if (tab.environmentKind === 'local') {
      queueTerminal(tab.id, { type: 'local', directory: tab.directory });
      return;
    }
    if (tab.environmentKind === 'wsl' && tab.distribution) {
      queueTerminal(tab.id, {
        type: 'wsl',
        distribution: tab.distribution,
        directory: tab.directory,
      });
      return;
    }
    if (!host) return;
    onBind(host.id);
    queueTerminal(tab.id, {
      type: 'ssh',
      hostId: host.id,
      directory: tab.directory,
    });
  };
  return (
    <div className="terminal-view">
      <div className="terminal-tools">
        <span>{tab.directory ?? host?.target ?? ''}</span>
        <div>
          {status?.status === 'connecting' && <small>连接中…</small>}
          {running ? (
            <button
              className="icon-button"
              title="断开"
              aria-label="断开终端"
              onClick={() => disconnectTerminal(tab.id)}
            >
              <Power size={14} />
            </button>
          ) : (
            initialized &&
            (host ||
              tab.environmentKind === 'local' ||
              tab.environmentKind === 'wsl') &&
            ['ssh', 'local', 'wsl'].includes(status?.operation ?? '') && (
              <button
                className="icon-button"
                title="重新连接"
                aria-label="重新连接终端"
                disabled={!desktop || !visible}
                onClick={connect}
              >
                <RotateCw size={14} />
              </button>
            )
          )}
        </div>
      </div>
      <div
        className="terminal-screen"
        ref={ref}
        style={{ display: initialized ? 'block' : 'none' }}
        aria-label={`${tab.title} 交互终端`}
      />
      {!initialized && (
        <div className="terminal-empty">
          {host ||
          tab.environmentKind === 'local' ||
          tab.environmentKind === 'wsl' ? (
            <Button variant="outline" disabled={!desktop} onClick={connect}>
              {host
                ? `连接 ${host.name}`
                : tab.environmentKind === 'wsl'
                  ? `打开 ${tab.distribution}`
                  : '打开本地终端'}
            </Button>
          ) : (
            <span>尚未关联 SSH 主机</span>
          )}
        </div>
      )}
      {status?.message && (
        <div
          className={`terminal-message ${status.status === 'error' ? 'error' : ''}`}
          role={status.status === 'error' ? 'alert' : 'status'}
        >
          {status.message}
        </div>
      )}
    </div>
  );
}
