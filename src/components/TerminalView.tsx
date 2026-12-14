import { t, ui } from '../lib/i18n';
import { recoveryNotice } from '../lib/terminal-recovery';
import { connectionPrompt } from '../lib/connection-prompt';
import { HostIcon, HostSummary } from './HostIdentity';
import { useEffect, useRef, useState } from 'react';
import { Power, RotateCw, LoaderCircle, Unplug } from 'lucide-react';
import { backend, desktop, type Host } from '../lib/backend';
import {
  attachTerminal,
  focusTerminal,
  disconnectTerminal,
  hasTerminal,
  restoreTerminal,
  queueTerminal,
  sendConnectionInput,
  useTerminalStatus,
} from '../lib/terminal-runtime';
import type { WorkTab } from '../lib/store';
import { Button } from './ui/button';
type TerminalProps = {
  tab: WorkTab;
  host?: Host;
  visible: boolean;
  focused?: boolean;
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
      persistentSession: tab.persistentSession,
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
    idle: t('未连接'),
    connecting: t('连接中'),
    connected: t('已连接'),
    running: t('运行中'),
    closed: t('已断开'),
    error: t('连接异常'),
  };
  return (
    <div className="terminal-tab-info">
      <span
        className="terminal-user"
        title={
          username ? t('SSH 用户') : t('用户名沿用 SSH Config，未单独解析')
        }
      >
        {username || 'SSH Config'}
      </span>
      <span
        className={`terminal-connection-state ${status?.status ?? 'idle'}`}
        title={labels[status?.status ?? 'idle']}
        aria-label={labels[status?.status ?? 'idle']}
      >
        <i />
        {status?.status === 'connecting' && <small>{t('连接中')}</small>}
      </span>
      {running ? (
        <button
          className="icon-button"
          title={t('断开')}
          aria-label={t('断开终端')}
          onClick={() => disconnectTerminal(props.tab.id)}
        >
          <Power size={14} />
        </button>
      ) : (
        initialized &&
        props.host && (
          <button
            className="icon-button"
            title={t('重新连接')}
            aria-label={t('重新连接终端')}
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
  const [submittedPrompt, setSubmittedPrompt] = useState('');
  const [manualAuth, setManualAuth] = useState(false);
  const [authValue, setAuthValue] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  useEffect(() => {
    setShowLogs(false);
    setSubmittedPrompt('');
    setManualAuth(false);
    setAuthValue('');
    setAuthError('');
  }, [status?.startedAt]);
  const prompt = connectionPrompt(status?.connectionOutput);
  const awaitingInput =
    !!prompt && submittedPrompt !== status?.connectionOutput;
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
    if (initialized && visible && ref.current)
      return attachTerminal(tab.id, ref.current);
  }, [tab.id, initialized, visible]);
  useEffect(() => {
    if (!visible || !props.focused || document.querySelector('[role="dialog"]'))
      return;
    if (ended) root.current?.focus({ preventScroll: true });
    else if (!progress) focusTerminal(tab.id);
  }, [tab.id, visible, props.focused, ended, progress]);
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
            {status?.status === 'connecting' && <small>{t('连接中…')}</small>}
            {running ? (
              <button
                className="icon-button"
                title={t('断开')}
                aria-label={t('断开终端')}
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
                  title={t('重新连接')}
                  aria-label={t('重新连接终端')}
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
        <div
          className={progress ? 'connection-progress' : 'terminal-live-content'}
        >
          {progress && (
            <>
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
                  {showLogs
                    ? ui('Hide logs', '隐藏日志')
                    : ui('Show logs', '显示日志')}
                </button>
              </header>
              <div
                className={'connection-route ' + (ended ? 'ended' : '')}
                role="progressbar"
                aria-label={
                  ended
                    ? ui('Connection ended', '连接已结束')
                    : ui('Connecting', '连接中')
                }
              >
                <span />
                <i />
              </div>
              <strong>
                {status?.status === 'connecting'
                  ? t('连接中…')
                  : status?.status === 'closed'
                    ? t('已断开')
                    : ui('Connection failed', '连接失败')}
              </strong>
            </>
          )}
          <div
            className={progress ? 'connection-log' : 'terminal-output'}
            style={{
              display: progress && !showLogs ? 'none' : undefined,
            }}
          >
            {progress && showLogs && (
              <ol
                className="connection-log-events"
                aria-label={ui('Connection log', '连接日志')}
                aria-live="polite"
              >
                {status?.startedAt && (
                  <li>
                    <time>
                      {new Date(status.startedAt).toLocaleTimeString()}
                    </time>
                    <span>
                      {ui('Opening SSH connection to', '正在连接至')}{' '}
                      {host?.target}
                    </span>
                  </li>
                )}
                {status?.ptyStartedAt && (
                  <li>
                    <time>
                      {new Date(status.ptyStartedAt).toLocaleTimeString()}
                    </time>
                    <span>
                      {ui(
                        'SSH process started. Waiting for the remote shell.',
                        'SSH 进程已启动，正在等待远端 Shell。',
                      )}
                    </span>
                  </li>
                )}
                {ended && (
                  <li>
                    <span>
                      {status?.message ||
                        ui(
                          'The connection ended before the remote shell was ready.',
                          '远端 Shell 就绪前连接已结束。',
                        )}
                    </span>
                  </li>
                )}
              </ol>
            )}
            {progress && showLogs && status?.connectionOutput?.trim() && (
              <pre className="connection-log-output">
                {status.connectionOutput}
              </pre>
            )}
            {progress &&
              showLogs &&
              !ended &&
              !awaitingInput &&
              !manualAuth && (
                <button
                  className="connection-log-toggle"
                  onClick={() => setManualAuth(true)}
                >
                  {ui('Send verification input…', '发送验证输入…')}
                </button>
              )}
            <div
              className={
                'terminal-screen' +
                (progress ? ' connection-terminal-buffer' : '')
              }
              aria-hidden={progress}
              ref={ref}
              style={{
                display:
                  initialized && (!progress || (status?.hasOutput && showLogs))
                    ? 'block'
                    : 'none',
              }}
              aria-label={t('{0} 交互终端', tab.title)}
            />
          </div>

          {progress && ended && !showLogs && (
            <p className="connection-error-summary">
              {status?.code != null
                ? ui('Exit code ' + status.code, '退出码 ' + status.code)
                : ui(
                    'Show logs for the failure reason.',
                    '显示日志可查看失败原因。',
                  )}
            </p>
          )}
          {progress && !ended && (awaitingInput || manualAuth) && (
            <div className="connection-auth">
              <form
                onSubmit={async (event) => {
                  event.preventDefault();
                  if (authBusy) return;
                  setAuthBusy(true);
                  setAuthError('');
                  try {
                    await sendConnectionInput(tab.id, authValue);
                    setSubmittedPrompt(status?.connectionOutput ?? '');
                    setManualAuth(false);
                    setAuthValue('');
                  } catch (error) {
                    setAuthError(String(error));
                  } finally {
                    setAuthBusy(false);
                  }
                }}
              >
                <label>
                  {prompt === 'confirmation'
                    ? ui(
                        'Confirm host fingerprint (yes/no)',
                        '确认主机指纹（yes/no）',
                      )
                    : ui(
                        'SSH password or verification code',
                        'SSH 密码或验证码',
                      )}
                  <input
                    autoFocus
                    type={prompt === 'confirmation' ? 'text' : 'password'}
                    autoComplete="off"
                    value={authValue}
                    disabled={authBusy}
                    onChange={(event) => setAuthValue(event.target.value)}
                  />
                </label>
                <Button type="submit" disabled={authBusy}>
                  {ui('Send', '发送')}
                </Button>
                {authError && <p role="alert">{authError}</p>}
              </form>
            </div>
          )}
          {progress && ended && (
            <div className="connection-actions">
              <Button variant="outline" onClick={props.onClose}>
                {t('关闭')}
              </Button>
              <Button variant="outline" onClick={props.onEdit}>
                {ui('Edit host', '编辑主机')}
              </Button>
              <Button onClick={connect}>{t('重新连接')}</Button>
            </div>
          )}
          {progress && !ended && (
            <div className="connection-actions">
              <Button variant="outline" onClick={props.onClose}>
                {t('关闭')}
              </Button>
            </div>
          )}
        </div>
      </div>
      {props.compactConnection && status?.status === 'connecting' && (
        <div className="compact-connecting">
          <LoaderCircle className="spin" size={13} />
          {t('连接中…')}
        </div>
      )}
      {!progress && recovery && (
        <div
          className={'terminal-inline-notice ' + recovery.phase}
          title={
            tab.persistentSession
              ? ui(
                  'Reconnect to the named tmux session, creating it if missing.',
                  '接回指定的 tmux 会话。若会话不存在，将新建同名会话。',
                )
              : recovery.detail
                  .split(' · ')
                  .map((part) => t(part))
                  .join(' · ')
          }
          role="status"
        >
          <Unplug size={14} />
          <div>
            <strong>{t(recovery.label)}</strong>
            {status?.status === 'error' && status.message && (
              <span title={status.message}>{status.message}</span>
            )}
          </div>
          {ended && (
            <>
              {host && props.onEdit && (
                <button className="inline-edit" onClick={props.onEdit}>
                  {ui('Edit Host', '编辑主机')}
                </button>
              )}
              <Button
                variant="outline"
                disabled={!desktop || !visible}
                onClick={connect}
              >
                {tab.persistentSession
                  ? ui('Reattach · ', '接回 · ') + tab.persistentSession
                  : t('重连 · 新 Shell')}
              </Button>
              <button
                className="inline-close"
                aria-label={t('关闭终端')}
                onClick={props.onClose}
              >
                {t('关闭')}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
