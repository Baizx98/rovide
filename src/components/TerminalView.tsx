import { useEffect, useRef, useState } from 'react';
import { Power, RotateCw } from 'lucide-react';
import { backend, desktop, type Host } from '../lib/backend';
import {
  attachTerminal,
  disconnectTerminal,
  hasTerminal,
  restoreTerminal,
  queueTerminal,
  useTerminalStatus,
} from '../lib/terminal-runtime';
import type { WorkTab } from '../lib/store';
import { Button } from './ui/button';
type TerminalProps = {
  tab: WorkTab;
  host?: Host;
  visible: boolean;
  onBind: (id: string) => void;
};
function useTerminalControls({ tab, host, onBind }: TerminalProps) {
  const status = useTerminalStatus((s) => s.sessions[tab.id]);
  const initialized = hasTerminal(tab.id);
  const running =
    !!status && ['connecting', 'connected', 'running'].includes(status.status);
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
  return { status, initialized, running, connect };
}
export function TerminalTabInfo(props: TerminalProps) {
  const { status, initialized, running, connect } = useTerminalControls(props);
  const [resolvedUser, setResolvedUser] = useState('');
  useEffect(() => {
    let cancelled = false;
    setResolvedUser('');
    // Existing read-only SSH Config resolution; no connection or PTY is opened.
    if (props.host && !props.host.username && desktop)
      void backend
        .resolveHost(props.host.id)
        .then((value) => {
          if (!cancelled) setResolvedUser(value.username);
        })
        .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [props.host]);
  const username = props.host?.username || resolvedUser;
  const labels = {
    idle: '未连接',
    connecting: '连接中',
    connected: '已连接',
    running: '运行中',
    closed: '已断开',
    error: '连接异常',
  };
  return (
    <div className="terminal-tab-info">
      <span
        className="terminal-user"
        title={username ? 'SSH 用户' : '用户名沿用 SSH Config，未单独解析'}
      >
        {username || 'SSH Config'}
      </span>
      <span
        className={`terminal-connection-state ${status?.status ?? 'idle'}`}
        title={labels[status?.status ?? 'idle']}
        aria-label={labels[status?.status ?? 'idle']}
      >
        <i />
        {status?.status === 'connecting' && <small>连接中</small>}
      </span>
      {running ? (
        <button
          className="icon-button"
          title="断开"
          aria-label="断开终端"
          onClick={() => disconnectTerminal(props.tab.id)}
        >
          <Power size={14} />
        </button>
      ) : (
        initialized &&
        props.host && (
          <button
            className="icon-button"
            title="重新连接"
            aria-label="重新连接终端"
            disabled={!desktop || !props.visible}
            onClick={connect}
          >
            <RotateCw size={14} />
          </button>
        )
      )}
    </div>
  );
}
export function TerminalView(
  props: TerminalProps & { embeddedHeader?: boolean; onClose?: () => void },
) {
  const { tab, host, visible, embeddedHeader } = props;
  const { status, initialized, running, connect } = useTerminalControls(props);
  const ref = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const ended =
    !initialized || status?.status === 'closed' || status?.status === 'error';
  useEffect(() => {
    if (visible && desktop && !hasTerminal(tab.id))
      restoreTerminal(
        tab.id,
        tab.environmentKind === 'local'
          ? 'local'
          : tab.environmentKind === 'wsl'
            ? 'wsl'
            : 'ssh',
      );
  }, [visible, tab.id, tab.environmentKind]);
  useEffect(() => {
    if (visible && ended) root.current?.focus({ preventScroll: true });
  }, [visible, ended]);
  useEffect(() => {
    if (initialized && visible && ref.current)
      return attachTerminal(tab.id, ref.current);
  }, [tab.id, initialized, visible]);
  return (
    <div
      className="terminal-view"
      ref={root}
      tabIndex={-1}
      onPointerDown={() => {
        if (ended) root.current?.focus({ preventScroll: true });
      }}
      onKeyDownCapture={(e) => {
        if (
          !visible ||
          !ended ||
          e.nativeEvent.isComposing ||
          e.ctrlKey ||
          e.altKey ||
          e.metaKey
        )
          return;
        if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          if (!e.repeat && desktop) connect();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          props.onClose?.();
        }
      }}
    >
      {!embeddedHeader && (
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
      )}
      <div
        className="terminal-screen"
        ref={ref}
        style={{ display: initialized ? 'block' : 'none' }}
        aria-label={`${tab.title} 交互终端`}
      />
      {ended ? (
        <div className="terminal-end-notice" role="status">
          <span title={status?.message}>
            {status?.status === 'error' ? '连接失败' : '已断连'}
            {status?.message ? ' · ' + status.message : ''}
          </span>
          <div>
            <Button
              variant="outline"
              disabled={!desktop || !visible}
              onClick={connect}
            >
              Enter 重连
            </Button>
            <Button variant="outline" onClick={props.onClose}>
              Esc 关闭
            </Button>
          </div>
        </div>
      ) : (
        status?.message && (
          <div
            className={`terminal-message ${status.status === 'error' ? 'error' : ''}`}
            role={status.status === 'error' ? 'alert' : 'status'}
          >
            {status.message}
          </div>
        )
      )}
    </div>
  );
}
