import { recoveryNotice } from '../lib/terminal-recovery';
import { HostIcon, HostSummary } from './HostIdentity';
import { useEffect, useRef, useState } from 'react';
import { Power, RotateCw, LoaderCircle, Unplug } from 'lucide-react';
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
  props: TerminalProps & {
    embeddedHeader?: boolean;
    compactConnection?: boolean;
    onClose?: () => void;
    onEdit?: () => void;
  },
) {
  const { tab, host, visible, embeddedHeader } = props;
  const {
    status,
    initialized,
    running,
    connect: connectCore,
  } = useTerminalControls(props);
  const [retried, setRetried] = useState(false);
  const connect = () => {
    setRetried(true);
    connectCore();
  };
  const previousStatus = useRef(status?.status);
  useEffect(() => {
    if (
      (status?.status === 'closed' || status?.status === 'error') &&
      ['connected', 'running'].includes(previousStatus.current ?? '')
    )
      setRetried(false);
    previousStatus.current = status?.status;
    if (retried && ['connected', 'running'].includes(status?.status ?? '')) {
      const timer = setTimeout(() => setRetried(false), 1800);
      return () => clearTimeout(timer);
    }
  }, [status?.status, retried]);
  const recovery = recoveryNotice(status, retried);
  const [showLogs, setShowLogs] = useState(false);
  useEffect(() => {
    if (status?.status === 'error') setShowLogs(true);
    if (status?.status === 'connecting') setShowLogs(false);
  }, [status?.status]);
  const [everConnected, setEverConnected] = useState(false);
  useEffect(() => {
    if (status?.status === 'connected' || status?.status === 'running')
      setEverConnected(true);
  }, [status?.status]);
  const progress =
    !props.compactConnection &&
    !!host &&
    !everConnected &&
    !status?.wasConnected &&
    !!status &&
    ['connecting', 'error', 'closed'].includes(status.status);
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
      className={'terminal-view ' + (progress ? 'connection-layout' : '')}
      ref={root}
      tabIndex={-1}
      onPointerDown={() => {
        if (ended) root.current?.focus({ preventScroll: true });
      }}
      onKeyDownCapture={(e) => {
        if (
          !visible ||
          !!(e.target as HTMLElement).closest('button') ||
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
        className={progress ? 'connection-card-shell' : 'terminal-live-shell'}
      >
        {progress && (
          <div className="connection-progress">
            <header className="connection-card-heading">
              <HostIcon host={host} size={32} />
              <div>
                <h3>{host?.name}</h3>
                <HostSummary host={host} />
              </div>
              <button
                className="connection-log-toggle"
                onClick={() => setShowLogs((v) => !v)}
                aria-expanded={showLogs}
              >
                {showLogs ? 'Hide logs' : 'Show logs'}
              </button>
            </header>
            <div
              className={'connection-route ' + (ended ? 'ended' : '')}
              role="progressbar"
              aria-label={ended ? 'Connection ended' : 'Connecting'}
            >
              <span />
              <i />
            </div>
            <strong>
              {status?.status === 'connecting'
                ? 'Connecting…'
                : status?.status === 'closed'
                  ? 'Disconnected'
                  : 'Connection failed'}
            </strong>
            {ended && status?.message && (
              <p className="connection-error-detail">{status.message}</p>
            )}
            {ended && (
              <div className="connection-actions">
                <Button variant="outline" onClick={props.onClose}>
                  Close
                </Button>
                <Button variant="outline" onClick={props.onEdit}>
                  Edit Host
                </Button>
                <Button onClick={connect}>Start over</Button>
              </div>
            )}
            {!ended && (
              <div className="connection-actions">
                <Button variant="outline" onClick={props.onClose}>
                  Close
                </Button>
              </div>
            )}
          </div>
        )}
        <div
          className="terminal-screen"
          ref={ref}
          style={{
            display: initialized && (!progress || showLogs) ? 'block' : 'none',
          }}
          aria-label={`${tab.title} 交互终端`}
        />
      </div>
      {props.compactConnection && status?.status === 'connecting' && (
        <div className="compact-connecting">
          <LoaderCircle className="spin" size={13} />
          Connecting…
        </div>
      )}
      {!progress && recovery && (
        <div
          className={'terminal-inline-notice ' + recovery.phase}
          title={recovery.detail}
          role="status"
        >
          <Unplug size={14} />
          <div>
            <strong>{recovery.label}</strong>
          </div>
          {ended && (
            <>
              {props.onEdit && (
                <button className="inline-edit" onClick={props.onEdit}>
                  Edit Host
                </button>
              )}
              <Button
                variant="outline"
                disabled={!desktop || !visible}
                onClick={connect}
              >
                重连 · 新 Shell
              </Button>
              <button
                className="inline-close"
                aria-label="关闭终端"
                onClick={props.onClose}
              >
                关闭
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
