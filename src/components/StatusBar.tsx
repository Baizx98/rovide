import { createPortal } from 'react-dom';
import { ResourcePanel, useProxyResult } from './Diagnostics';
import { useEffect, useState, type ReactNode } from 'react';
import {
  Activity,
  AlertCircle,
  Clock3,
  Cpu,
  Database,
  HardDrive,
  Layers,
  Network,
  Server,
  SquareTerminal,
  UserRound,
  ArrowUpRight,
  ChevronUp,
  SlidersHorizontal,
  Folder,
  Plus,
} from 'lucide-react';
import { t, ui } from '../lib/i18n';
import { formatDuration } from '../lib/ui-format';
import { usePreferences } from '../lib/ui-store';
import { useAppStore } from '../lib/store';
import { useTerminalStatus } from '../lib/terminal-runtime';
import { useOperations } from '../lib/operations';
import type { HostInventory } from '../lib/backend';
import { Modal } from './Modal';
import { bytes, HostResources, rate, useHostMetrics } from './HostResources';

export function StatusBar({
  monitor,
  setMonitor,
  inventory,
  onSettings,
}: {
  monitor: boolean;
  setMonitor: (v: boolean) => void;
  inventory?: HostInventory;
  onSettings: () => void;
}) {
  const layouts = useAppStore((s) => s.layouts);
  const prefs = usePreferences();
  const operations = useOperations();
  const statuses = useTerminalStatus((s) => s.sessions);
  const [mini, setMini] = useState(false);
  useEffect(() => {
    if (!mini) return;
    const outside = (e: PointerEvent) => {
      if (!(e.target as Element).closest('.compact-panel,.status-bar'))
        setMini(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMini(false);
    };
    window.addEventListener('pointerdown', outside);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', outside);
      window.removeEventListener('keydown', esc);
    };
  }, [mini]);
  const [open, setOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string>();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const terminals = Object.values(layouts)
    .flatMap((layout) => layout.tabs)
    .filter(
      (tab) =>
        tab.kind === 'terminal' &&
        ['ssh', 'wsl', 'local', undefined].includes(
          statuses[tab.id]?.operation,
        ),
    );
  const activeTab = operations.vaultActive
    ? terminals.find((tab) => tab.id === operations.vaultTerminalId)
    : undefined;
  const selectedTab =
    (open ? terminals.find((tab) => tab.id === selectedId) : undefined) ??
    activeTab ??
    (open ? terminals[0] : undefined);
  const active = activeTab ? statuses[activeTab.id] : undefined;
  const selected = selectedTab ? statuses[selectedTab.id] : undefined;
  const host = inventory?.hosts.find((item) => item.id === activeTab?.hostId);
  const selectedHost = inventory?.hosts.find(
    (item) => item.id === selectedTab?.hostId,
  );
  const selectedStart = selected?.connectedAt ?? selected?.startedAt;
  const targetId =
    selected?.status === 'connected' && prefs.statusMonitor
      ? selected.hostId
      : undefined;
  const proxyState = useProxyResult(targetId);
  const samples = useHostMetrics(targetId, prefs.monitorInterval);
  const metrics = samples?.samples.at(-1);
  const inline =
    activeTab?.hostId && activeTab.hostId === targetId ? metrics : undefined;
  const connected = new Set(
    terminals.flatMap((tab) =>
      statuses[tab.id]?.status === 'connected' && tab.hostId
        ? [tab.hostId]
        : [],
    ),
  ).size;
  const errors = terminals.filter(
    (tab) => statuses[tab.id]?.status === 'error',
  );
  const inlineError = samples?.error && activeTab?.hostId === targetId;
  const uptime = (start?: number, end?: number) =>
    start == null
      ? '—'
      : formatDuration(
          Math.max(0, ((end ?? now) - start) / 1000),
          prefs.durationStyle,
          prefs.language,
        );
  const stateNames = {
    connected: t('已连接'),
    running: t('运行中'),
    connecting: t('连接中'),
    closed: t('已断开'),
    error: t('异常'),
    idle: t('未连接'),
  };
  const network =
    inline?.network.find((item) => item.name === inline.primaryInterface) ??
    inline?.network[0];
  const disk = inline?.disks.reduce(
    (total, device) => ({
      read: total.read + device.read,
      write: total.write + device.write,
    }),
    { read: 0, write: 0 },
  );
  const gpuLoads =
    inline?.gpus.flatMap((gpu) => (gpu.percent == null ? [] : [gpu.percent])) ??
    [];
  const mount =
    (inline && active?.cwd
      ? inline.mounts
          .filter(
            (entry) =>
              entry.mount === '/' ||
              active.cwd === entry.mount ||
              active.cwd?.startsWith(entry.mount + '/'),
          )
          .sort((a, b) => b.mount.length - a.mount.length)[0]
      : undefined) ?? inline?.mounts[0];
  const title = ui('Connections and resources', '连接与资源');
  const activate = (id: string) => {
    setOpen(false);
    window.dispatchEvent(
      new CustomEvent('rovide:terminal-select', { detail: id }),
    );
  };
  const showOverview = () => {
    setSelectedId(
      activeTab?.id ??
        terminals.find((tab) => statuses[tab.id]?.status === 'connected')?.id ??
        terminals[0]?.id,
    );
    setOpen(true);
  };

  const slot = document.querySelector('.vault-session-body');
  const resource =
    active?.status === 'connected' &&
    activeTab?.hostId &&
    prefs.statusMonitor &&
    !open
      ? {
          hostId: activeTab.hostId,
          name: host?.name ?? activeTab.title,
          samples: samples?.samples,
          error: samples?.error,
        }
      : undefined;
  return (
    <>
      <footer
        className="status-bar status-overview pulse"
        data-density={prefs.statusDensity}
        data-appearance={prefs.statusAppearance}
        data-labels={prefs.statusShowLabels}
      >
        <div className="status-strip" aria-label={title}>
          <button
            className="status-item"
            aria-haspopup="dialog"
            aria-expanded={open}
            title={title}
            aria-label={title}
            onClick={showOverview}
          >
            <Activity size={15} />
            <span>{ui('Sessions', '会话')}</span>
            <ChevronUp size={13} />
          </button>
          <button className="status-item counts" onClick={showOverview}>
            <SquareTerminal size={14} aria-hidden="true" />
            <strong>{terminals.length}</strong>
            <span className="status-label">{ui('terminals', '个终端')}</span>
            <Server size={13} aria-hidden="true" />
            <strong>{connected}</strong>
            <span className="status-label">{ui('online', '台在线')}</span>
          </button>
          {activeTab && prefs.statusProject && (
            <button
              className="status-item"
              aria-haspopup="dialog"
              title={activeTab.title}
              onClick={showOverview}
            >
              <UserRound size={13} aria-hidden="true" />
              <strong>
                {active?.username ??
                  host?.username ??
                  (activeTab.hostId ? '—' : activeTab.title)}
              </strong>
              {host && (
                <span className="status-host-name">
                  {prefs.statusShowHostAddress ? host.target : host.name}
                </span>
              )}
            </button>
          )}
          {active?.cwd && prefs.statusCwd && (
            <button
              className="status-item pulse-path"
              title={active.cwd}
              onClick={showOverview}
            >
              <Folder size={14} />
              <span>{active.cwd}</span>
            </button>
          )}
          <span className="pulse-space" />
          {!activeTab && (
            <button
              className="pulse-launch"
              onClick={() =>
                window.dispatchEvent(new Event('rovide:new-terminal'))
              }
            >
              <Plus size={14} />
              {ui('New terminal', '新建终端')}
              <kbd>Ctrl Shift T</kbd>
            </button>
          )}
          {prefs.statusDuration &&
            active &&
            (active.connectedAt != null || active.status === 'running') && (
              <StatusMetric
                icon={<Clock3 />}
                label={
                  activeTab?.hostId
                    ? ui('Connected time', '连接时长')
                    : ui('Elapsed', '运行时长')
                }
                value={uptime(
                  active.connectedAt ?? active.startedAt,
                  active.endedAt,
                )}
                onClick={showOverview}
              />
            )}
          {active?.status === 'connected' && prefs.statusMonitor && (
            <>
              <StatusMetric
                icon={<Network />}
                label="代理"
                value={proxyState}
                onClick={() => setMini(!mini)}
              />
              {inline && (
                <>
                  <StatusMetric
                    icon={<Cpu />}
                    label="CPU"
                    value={inline.cpuPercent.toFixed(1) + '%'}
                    onClick={() => setMini(!mini)}
                  />
                  <StatusMetric
                    icon={<Activity />}
                    label="GPU"
                    value={gpuLoads.length ? gpuLoads.join('% / ') + '%' : '—'}
                    onClick={() => setMini(!mini)}
                  />
                  <StatusMetric
                    icon={<HardDrive />}
                    label={mount?.mount ?? ui('Mount', '挂载盘')}
                    value={
                      mount
                        ? bytes(mount.available) + ' / ' + bytes(mount.total)
                        : '—'
                    }
                    onClick={() => setMini(!mini)}
                  />
                  <StatusMetric
                    icon={<Network />}
                    label={network?.name ?? ui('Network', '网络')}
                    value={
                      network
                        ? '↓ ' +
                          rate(network.receive) +
                          ' ↑ ' +
                          rate(network.transmit)
                        : '—'
                    }
                    onClick={() => setMini(!mini)}
                  />
                  <StatusMetric
                    icon={<Database />}
                    label="I/O"
                    value={
                      disk && inline.disks.length
                        ? ui('R ', '读 ') +
                          rate(disk.read) +
                          ui(' W ', ' 写 ') +
                          rate(disk.write)
                        : '—'
                    }
                    onClick={() => setMini(!mini)}
                  />
                </>
              )}
              {!inline && selectedTab?.hostId === activeTab?.hostId && (
                <StatusMetric
                  icon={<Activity />}
                  label={ui('Resources', '资源')}
                  value={
                    inlineError
                      ? ui('Unavailable', '不可用')
                      : ui('Sampling…', '采集中…')
                  }
                  onClick={() => setMini(!mini)}
                />
              )}
            </>
          )}
          {!!operations.sftpPending && (
            <StatusMetric
              icon={<Layers />}
              label="SFTP"
              value={operations.sftpPending}
              onClick={showOverview}
            />
          )}
          {!!errors.length && (
            <StatusMetric
              icon={<AlertCircle />}
              label={ui('Errors', '异常')}
              value={errors.length}
              onClick={showOverview}
            />
          )}
          {prefs.statusClock && (
            <time className="status-local-clock">
              {new Date(now).toLocaleTimeString(prefs.language, {
                hour: '2-digit',
                minute: '2-digit',
                ...(prefs.statusClockFormat.endsWith('seconds')
                  ? { second: '2-digit' }
                  : {}),
                hourCycle: prefs.statusClockFormat.startsWith('12h')
                  ? 'h12'
                  : 'h23',
              })}
            </time>
          )}
        </div>
        <button
          className="pulse-settings"
          aria-label={ui('Customize status bar', '自定义状态栏')}
          title={ui('Customize status bar', '自定义状态栏')}
          onClick={onSettings}
        >
          <SlidersHorizontal size={15} />
        </button>
        <Modal
          restoreTerminal
          className="pulse-drawer"
          title={title}
          description=""
          open={open}
          onClose={() => setOpen(false)}
        >
          <header className="pulse-heading">
            <Activity size={19} />
            <strong>{title}</strong>
          </header>
          <div className="pulse-body">
            <div className="pulse-stats">
              {[
                [ui('Terminals', '终端'), terminals.length],
                [ui('Online hosts', '在线主机'), connected],
                [ui('Errors', '异常'), errors.length],
              ].map(([name, n]) => (
                <div key={name}>
                  <span>{name}</span>
                  <b>{n}</b>
                </div>
              ))}
            </div>
            {terminals.length > 0 ? (
              <>
                <div className="pulse-list">
                  {terminals.map((tab, index) => {
                    const state = statuses[tab.id]?.status ?? 'idle';
                    return (
                      <button
                        key={tab.id}
                        aria-pressed={tab.id === selectedTab?.id}
                        onDoubleClick={() => activate(tab.id)}
                        onClick={() => setSelectedId(tab.id)}
                      >
                        <small>{String(index + 1).padStart(2, '0')}</small>
                        <strong>
                          {tab.title}
                          {prefs.statusCwd && statuses[tab.id]?.cwd && (
                            <small>{statuses[tab.id]?.cwd}</small>
                          )}
                        </strong>
                        <i className="status-dot" data-state={state} />
                        {stateNames[state]}
                      </button>
                    );
                  })}
                </div>
                <div className="pulse-actions">
                  <strong>{ui('Session details', '会话详情')}</strong>
                  {selectedTab && (
                    <button
                      className="button button-outline"
                      onClick={() => activate(selectedTab.id)}
                    >
                      {t('打开终端')} <ArrowUpRight size={15} />
                    </button>
                  )}
                </div>
                {selectedTab && (
                  <>
                    <dl className="status-info-grid connection-summary">
                      <div>
                        <dt>
                          {selectedTab.hostId
                            ? ui('Login user', '登录用户')
                            : ui('Environment', '运行环境')}
                        </dt>
                        <dd>
                          {selected?.username ??
                            selectedHost?.username ??
                            (selectedTab.hostId
                              ? '—'
                              : (selectedTab.distribution ??
                                selectedTab.title))}
                        </dd>
                      </div>
                      <div>
                        <dt>
                          {selectedTab.hostId
                            ? ui('Connected at', '连接时间')
                            : ui('Started', '启动时间')}
                        </dt>
                        <dd>
                          {selectedStart
                            ? new Date(selectedStart).toLocaleString(
                                prefs.language,
                              )
                            : '—'}
                        </dd>
                      </div>
                      <div>
                        <dt>{ui('Duration', '时长')}</dt>
                        <dd>
                          {uptime(
                            selected?.connectedAt ?? selected?.startedAt,
                            selected?.endedAt,
                          )}
                        </dd>
                      </div>
                      {selectedHost && (
                        <div>
                          <dt>{ui('Host', '主机')}</dt>
                          <dd>{selectedHost.target}</dd>
                        </div>
                      )}
                      {prefs.statusCwd && selected?.cwd && (
                        <div>
                          <dt>{t('当前目录')}</dt>
                          <dd>{selected.cwd}</dd>
                        </div>
                      )}
                    </dl>
                    {selected?.status === 'error' && (
                      <p className="resource-error" role="alert">
                        {selected.message ?? t('终端连接失败')}
                      </p>
                    )}
                    {targetId &&
                      (metrics ? (
                        <HostResources
                          metrics={metrics}
                          history={
                            prefs.monitorHistory ? (samples?.samples ?? []) : []
                          }
                        />
                      ) : samples?.error ? (
                        <p className="resource-error" role="alert">
                          {samples.error}
                        </p>
                      ) : (
                        <p role="status" className="resource-loading">
                          {t('正在采集主机状态…')}
                        </p>
                      ))}
                  </>
                )}
              </>
            ) : (
              <div className="pulse-empty">
                <SquareTerminal size={35} />
                <p>{ui('No terminal sessions', '尚无终端会话')}</p>
                <button
                  onClick={() => {
                    setOpen(false);
                    window.dispatchEvent(new Event('rovide:new-terminal'));
                  }}
                >
                  <Plus size={16} />
                  {ui('New terminal', '新建终端')}
                </button>
              </div>
            )}
            {!!operations.sftpPending && (
              <p role="status" className="resource-updated">
                {t('{0} 个文件操作进行中', operations.sftpPending)}
              </p>
            )}
          </div>
          <button
            className="pulse-config"
            onClick={() => {
              setOpen(false);
              onSettings();
            }}
          >
            <SlidersHorizontal size={16} />
            {ui('Customize status bar', '自定义状态栏')}
          </button>
        </Modal>
      </footer>
      {mini && resource && (
        <ResourcePanel
          {...resource}
          mini
          close={() => setMini(false)}
          expand={() => {
            setMini(false);
            setMonitor(true);
          }}
        />
      )}
      {monitor &&
        slot &&
        resource &&
        createPortal(
          <ResourcePanel {...resource} close={() => setMonitor(false)} />,
          slot,
        )}
    </>
  );
}

function StatusMetric({
  icon,
  label,
  value,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      className="status-item"
      aria-haspopup="dialog"
      title={label}
      onClick={onClick}
    >
      {icon}
      <span className="status-label">{label}</span>
      <strong>{value}</strong>
    </button>
  );
}
