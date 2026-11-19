import { useEffect, useState, type ReactNode } from 'react';
import {
  Activity,
  AlertCircle,
  Clock3,
  Copy,
  Folder,
  FolderOpen,
  Layers,
  Server,
  SquareTerminal,
} from 'lucide-react';
import { t, ui } from '../lib/i18n';
import { formatDuration } from '../lib/ui-format';
import { usePreferences, useVaultData } from '../lib/ui-store';
import { useAppStore } from '../lib/store';
import { useTerminalStatus } from '../lib/terminal-runtime';
import { useOperations } from '../lib/operations';
import type { HostInventory } from '../lib/backend';
import { Modal } from './Modal';
import { MonitorPopover } from './MonitorPopover';

type Panel = 'connection' | 'sessions' | 'sftp' | 'monitor' | 'errors';
function Metric({
  label,
  value,
  tone,
}: {
  label: string;
  value: ReactNode;
  tone?: string;
}) {
  return (
    <div className="status-metric" data-tone={tone}>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
export function StatusBar({ inventory }: { inventory?: HostInventory }) {
  const store = useAppStore(),
    prefs = usePreferences(),
    operations = useOperations();
  const allStatuses = useTerminalStatus((s) => s.sessions);
  const logs = useVaultData((s) => s.logs);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [now, setNow] = useState(Date.now());
  const [copyNotice, setCopyNotice] = useState('');
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    setCopyNotice('');
  }, [panel]);
  const terminals = Object.values(store.layouts)
    .flatMap((layout) => layout.tabs)
    .filter((tab) => tab.kind === 'terminal');
  const statuses = allStatuses;
  const activeId = operations.vaultActive
    ? operations.vaultTerminalId
    : undefined;
  const active = activeId ? statuses[activeId] : undefined;
  const activeTab = terminals.find((tab) => tab.id === activeId);
  const hostId = operations.vaultActive ? operations.vaultHostId : undefined;
  const host = inventory?.hosts.find((item) => item.id === hostId);
  const values = Object.values(statuses);
  const running = values.filter((item) =>
    ['connected', 'running'].includes(item.status),
  ).length;
  const waiting = values.filter((item) => item.status === 'connecting').length;
  const errors = terminals.filter(
    (tab) => statuses[tab.id]?.status === 'error',
  );
  const connected = new Set(
    values
      .filter((item) => item.status === 'connected' && item.hostId)
      .map((item) => item.hostId),
  ).size;
  const elapsed = active?.startedAt
    ? Math.max(0, Math.floor((now - active.startedAt) / 1000))
    : undefined;
  const duration = (started?: number, ended?: number) =>
    started
      ? formatDuration(
          Math.max(0, ((ended ?? now) - started) / 1000),
          prefs.durationStyle,
          prefs.language,
        )
      : '—';
  const stateNames: Record<string, string> = {
    connected: t('已连接'),
    running: t('运行中'),
    connecting: t('连接中'),
    closed: t('已断开'),
    error: t('异常'),
    idle: t('未连接'),
  };
  const contextTitle = operations.vaultActive
    ? (host?.name ?? activeTab?.title ?? t('终端工作区'))
    : 'SSH Vault';
  const cwd = active?.cwd;
  const endpoint = host
    ? [
        host.username ? host.username + '@' : '',
        host.target,
        host.port ? ':' + host.port : '',
      ].join('')
    : '';
  const titles: Record<Panel, string> = {
    connection: ui('Connection overview', '连接概览'),
    sessions: t('终端会话'),
    monitor: t('主机监视器'),
    sftp: ui('File operations', '文件操作'),
    errors: t('终端错误'),
  };
  const eventLogs = logs
    .filter(
      (log) =>
        log.category === 'sftp' && (hostId ? log.target === hostId : false),
    )
    .slice(0, 6);
  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopyNotice(ui('Copied', '已复制'));
    } catch {
      setCopyNotice(
        ui(
          'Copy failed. Select the text to copy it.',
          '复制失败，可选择文字手动复制。',
        ),
      );
    }
  };
  const open = (value: Panel) =>
    setPanel((current) => (current === value ? null : value));
  const buttonProps = (value: Panel, label: string) => ({
    title: label,
    'aria-label': label,
    'aria-expanded': panel === value,
    'aria-haspopup': 'dialog' as const,
    onClick: () => open(value),
  });
  return (
    <footer
      className="status-bar"
      data-density={prefs.statusDensity}
      data-appearance={prefs.statusAppearance}
      data-labels={prefs.statusShowLabels}
    >
      {prefs.statusProject && (
        <button
          data-status="Project"
          {...buttonProps(
            'connection',
            ui('View connection details', '查看连接详情'),
          )}
        >
          <Folder size={13} aria-hidden="true" />
          <span className="status-context-name">{contextTitle}</span>
          {prefs.statusShowHostAddress && host && <small>{host.target}</small>}
        </button>
      )}
      {prefs.statusCwd && cwd && (
        <button data-status="Cwd" {...buttonProps('connection', cwd)}>
          <FolderOpen size={13} aria-hidden="true" />
          <span className="status-context-path">{cwd}</span>
        </button>
      )}
      <div className="status-spacer" />
      {prefs.statusMonitor && (
        <button
          data-status="Monitor"
          {...buttonProps('monitor', t('查看主机资源监视器'))}
        >
          <Activity size={13} aria-hidden="true" />
          <span className="status-label">{t('监视器')}</span>
        </button>
      )}
      {prefs.statusSessions && (
        <button
          data-status="Sessions"
          data-tone={waiting ? 'busy' : running ? 'live' : undefined}
          {...buttonProps('sessions', t('查看连接与终端列表'))}
        >
          <Server size={13} aria-hidden="true" />
          <b>{connected}</b>
          <span className="status-label">{t('台')}</span>
          <SquareTerminal size={13} aria-hidden="true" />
          <b>{running + waiting}</b>
          <span className="status-label">{t('个终端')}</span>
        </button>
      )}
      {prefs.statusDuration &&
        elapsed !== undefined &&
        active &&
        ['connected', 'running', 'connecting'].includes(active.status) && (
          <button
            data-status="Duration"
            {...buttonProps(
              'connection',
              ui(
                'Terminal runtime, including connection time',
                '终端运行时长（含连接等待）',
              ),
            )}
          >
            <Clock3 size={13} aria-hidden="true" />
            <time>
              {formatDuration(elapsed, prefs.durationStyle, prefs.language)}
            </time>
          </button>
        )}
      {prefs.statusSftp &&
        (prefs.statusShowIdle || operations.sftpPending > 0) && (
          <button
            data-status="Sftp"
            data-tone={operations.sftpPending ? 'busy' : undefined}
            {...buttonProps('sftp', t('查看文件传输状态'))}
          >
            <Layers size={13} aria-hidden="true" />
            <span className="status-label">SFTP</span>
            <span>{operations.sftpPending || ui('Idle', '空闲')}</span>
          </button>
        )}
      {prefs.statusClock && (
        <time
          className="status-local-clock"
          title={new Date(now).toLocaleDateString(prefs.language)}
        >
          {new Date(now).toLocaleTimeString(prefs.language, {
            hour: '2-digit',
            minute: '2-digit',
            ...(prefs.statusClockFormat.endsWith('seconds')
              ? { second: '2-digit' as const }
              : {}),
            hourCycle: prefs.statusClockFormat.startsWith('12h')
              ? 'h12'
              : 'h23',
          })}
        </time>
      )}
      {prefs.statusErrors && !!errors.length && (
        <button
          data-status="Errors"
          data-tone="error"
          {...buttonProps('errors', t('查看终端错误'))}
        >
          <AlertCircle size={13} aria-hidden="true" />
          <b>{errors.length}</b>
        </button>
      )}
      <Modal
        className="status-dashboard"
        placement="bottom"
        title={panel ? titles[panel] : ''}
        description=""
        open={!!panel}
        onClose={() => setPanel(null)}
      >
        <div className="status-card-heading">
          <span className="status-eyebrow">SSH VAULT</span>
          <h3>{panel ? titles[panel] : ''}</h3>
          <p>{host?.name ?? contextTitle}</p>
        </div>
        {panel === 'monitor' && <MonitorPopover hostId={hostId} />}
        {panel === 'connection' && (
          <>
            <div className="status-hero">
              <Server size={24} aria-hidden="true" />
              <div>
                <strong>
                  {host?.name ?? activeTab?.title ?? contextTitle}
                </strong>
                <span>{endpoint || ui('Local configuration', '本机配置')}</span>
              </div>
              <span
                className="status-state-badge"
                data-state={active?.status ?? 'idle'}
              >
                {stateNames[active?.status ?? 'idle']}
              </span>
            </div>
            <div className="status-metric-grid">
              <Metric
                label={ui('Session elapsed', '会话时长')}
                value={duration(active?.startedAt, active?.endedAt)}
              />
              <Metric
                label={ui('Active terminals', '活跃终端')}
                value={running + waiting}
              />
            </div>
            <dl className="status-info-grid">
              <div>
                <dt>{t('当前目录')}</dt>
                <dd>{cwd ?? ui('Not reported yet', '尚未报告')}</dd>
              </div>
              {prefs.statusDetailed && (
                <>
                  <div>
                    <dt>{ui('Source', '来源')}</dt>
                    <dd>
                      {host?.source === 'system'
                        ? 'SSH Config'
                        : host
                          ? 'Rovide'
                          : (activeTab?.environmentKind ?? 'Rovide')}
                    </dd>
                  </div>
                  <div>
                    <dt>{ui('Started', '启动时间')}</dt>
                    <dd>
                      {active?.startedAt
                        ? new Date(active.startedAt).toLocaleString(
                            prefs.language,
                          )
                        : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt>{ui('Jump hosts', '跳板链')}</dt>
                    <dd>
                      {host?.jumpHosts
                        ?.map(
                          (id) =>
                            inventory?.hosts.find((item) => item.id === id)
                              ?.name ?? id,
                        )
                        .join(' → ') ||
                        host?.proxyJump ||
                        ui('Direct / SSH Config', '直连或 SSH Config')}
                    </dd>
                  </div>
                  <div>
                    <dt>{ui('Proxy', '代理')}</dt>
                    <dd>
                      {host?.proxy
                        ? host.proxy.protocol.toUpperCase() +
                          ' · ' +
                          host.proxy.hostname +
                          ':' +
                          host.proxy.port
                        : ui('SSH Config / none', 'SSH Config 或无')}
                    </dd>
                  </div>
                  {!host && (
                    <div>
                      <dt>{ui('Configuration', '配置目录')}</dt>
                      <dd>{inventory?.appConfigPath ?? '~/.rovide'}</dd>
                    </div>
                  )}
                </>
              )}
            </dl>
            <div className="status-card-actions">
              {endpoint && (
                <button onClick={() => void copy(endpoint)}>
                  <Copy size={13} />
                  {ui('Copy address', '复制地址')}
                </button>
              )}
              {cwd && (
                <button onClick={() => void copy(cwd)}>
                  <Copy size={13} />
                  {ui('Copy path', '复制路径')}
                </button>
              )}
            </div>
            {copyNotice && (
              <p role="status" className="status-copy-notice">
                {copyNotice}
              </p>
            )}
          </>
        )}
        {panel === 'sessions' && (
          <>
            <div className="status-metric-grid three">
              <Metric
                label={ui('Running', '运行中')}
                value={running}
                tone="live"
              />
              <Metric
                label={ui('Connecting', '连接中')}
                value={waiting}
                tone="busy"
              />
              <Metric
                label={ui('Failed', '异常')}
                value={errors.length}
                tone="error"
              />
            </div>
            <div className="status-session-list">
              {terminals.map((tab) => (
                <button
                  key={tab.id}
                  className={tab.id === activeId ? 'selected' : ''}
                  onClick={() => {
                    window.dispatchEvent(
                      new CustomEvent('rovide:terminal-select', {
                        detail: tab.id,
                      }),
                    );
                    setPanel(null);
                  }}
                >
                  <span className="status-session-icon">
                    <SquareTerminal size={17} />
                  </span>
                  <span>
                    <strong>{tab.title}</strong>
                    <small>
                      {prefs.statusDetailed
                        ? (inventory?.hosts.find((h) => h.id === tab.hostId)
                            ?.target ??
                          tab.directory ??
                          ui('Local terminal', '本地终端'))
                        : duration(
                            statuses[tab.id]?.startedAt,
                            statuses[tab.id]?.endedAt,
                          )}
                    </small>
                  </span>
                  <span
                    className="status-state-badge"
                    data-state={statuses[tab.id]?.status ?? 'idle'}
                  >
                    {stateNames[statuses[tab.id]?.status ?? 'idle']}
                  </span>
                </button>
              ))}
            </div>
            {!terminals.length && (
              <div className="status-empty">
                <SquareTerminal size={26} />
                <strong>{ui('No terminals yet', '尚无终端会话')}</strong>
                <p>
                  {ui(
                    'Connect to a host or open a local terminal.',
                    '连接主机或打开本地终端。',
                  )}
                </p>
              </div>
            )}
          </>
        )}
        {panel === 'sftp' && (
          <>
            <div className="status-metric-grid">
              <Metric
                label={ui('All hosts · in progress', '全部主机 · 进行中')}
                value={operations.sftpPending}
                tone={operations.sftpPending ? 'busy' : undefined}
              />
              <Metric
                label={ui('Host', '所在主机')}
                value={host?.name ?? '—'}
              />
            </div>
            <p className="status-explanation">
              {operations.sftpPending
                ? t('{0} 个文件操作进行中', operations.sftpPending)
                : t('当前没有进行中的文件操作')}
            </p>
            {prefs.statusDetailed && (
              <div className="status-event-history">
                <h4>{ui('Recent operations', '最近操作')}</h4>
                {eventLogs.length ? (
                  eventLogs.map((log) => (
                    <div key={log.id}>
                      <span className="status-dot" data-state="connected" />
                      <div>
                        <strong>{log.event}</strong>
                        <small title={log.directory}>
                          {log.directory ?? log.detail}
                        </small>
                      </div>
                      <time>
                        {new Date(log.at).toLocaleTimeString(prefs.language, {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </time>
                    </div>
                  ))
                ) : (
                  <p>
                    {ui(
                      'No recorded operations for this host.',
                      '该主机暂无操作记录。',
                    )}
                  </p>
                )}
              </div>
            )}
          </>
        )}
        {panel === 'errors' && (
          <div className="status-error-list">
            {errors.map((tab) => (
              <article key={tab.id}>
                <div>
                  <AlertCircle size={17} />
                  <strong>{tab.title}</strong>
                </div>
                <p>{statuses[tab.id]?.message ?? t('终端连接失败')}</p>
                {prefs.statusDetailed && statuses[tab.id]?.connectionOutput && (
                  <pre>{statuses[tab.id].connectionOutput}</pre>
                )}
              </article>
            ))}
          </div>
        )}
      </Modal>
    </footer>
  );
}
