import { terminalIds } from '../lib/terminal-surface';
import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Folder,
  Monitor,
  Plus,
  Power,
  Server,
  Terminal,
} from 'lucide-react';
import {
  backend,
  desktop,
  type Host,
  type HostInventory,
} from '../lib/backend';
import { useTerminalStatus, disconnectTerminal } from '../lib/terminal-runtime';
import { useAppStore } from '../lib/store';
import type { Workspace } from '../lib/workspace';
import { usePreferences } from '../lib/ui-store';
export interface EnvironmentInventory {
  localName: string;
  localHome: string;
  wslDistributions: string[];
}
export function EnvironmentPanel({
  inventory,
  environments,
  onConnect,
  onOpenProject,
  onAdd,
  onSelect,
  selected,
  visible = true,
  projectNavigation = true,
}: {
  inventory?: HostInventory;
  environments?: EnvironmentInventory;
  onConnect: (host: Host) => void;
  onOpenProject: (project: Workspace) => void;
  onAdd: (kind: 'ssh' | 'wsl' | 'local', distribution?: string) => void;
  onSelect: (id: string) => void;
  selected: string;
  visible?: boolean;
  projectNavigation?: boolean;
}) {
  const [kind, setKind] = useState<'ssh' | 'wsl' | 'local'>('ssh');
  const preferences = usePreferences();
  const [expanded, setExpanded] = useState(true);
  const [metrics, setMetrics] = useState<
    Record<
      string,
      {
        cpuPercent: number;
        memoryUsed: number;
        memoryTotal: number;
        at: number;
        error?: string;
      }
    >
  >({});
  const rawStatuses = useTerminalStatus((s) => s.sessions);
  const layouts = useAppStore((s) => s.layouts);
  const allowed = terminalIds(layouts, 'workbench');
  const statuses = Object.fromEntries(
    Object.entries(rawStatuses).filter(([id]) => allowed.has(id)),
  );
  const workspaces = useAppStore((s) => s.workspaces);
  const inFlight = useRef(new Set<string>());
  const connectedHosts = [
    ...new Set(
      Object.values(statuses)
        .filter(
          (s) => s.operation === 'ssh' && s.status === 'connected' && s.hostId,
        )
        .map((s) => s.hostId!),
    ),
  ].sort();
  const connectedKey = connectedHosts.join('|');
  useEffect(() => {
    if (!desktop || !visible) return;
    let cancelled = false;
    const update = () => {
      for (const hostId of connectedHosts) {
        if (inFlight.current.has(hostId)) continue;
        inFlight.current.add(hostId);
        void backend
          .metrics(hostId)
          .then((value) => {
            if (!cancelled)
              setMetrics((m) => ({
                ...m,
                [hostId]: { ...value, at: Date.now() },
              }));
          })
          .catch((e) => {
            if (!cancelled)
              setMetrics((m) => ({
                ...m,
                [hostId]: {
                  cpuPercent: 0,
                  memoryUsed: 0,
                  memoryTotal: 0,
                  at: 0,
                  error: String(e),
                },
              }));
          })
          .finally(() => inFlight.current.delete(hostId));
      }
    };
    update();
    const timer = setInterval(update, 8000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [connectedKey, visible]);
  const byHost = (id: string) =>
    Object.entries(statuses).filter(
      ([, s]) =>
        s.operation === 'ssh' &&
        s.hostId === id &&
        ['connecting', 'connected'].includes(s.status),
    );
  const projects = workspaces.filter((p) => (p.kind ?? 'ssh') === kind);
  return (
    <section
      className={`environment-section ${expanded ? 'expanded' : ''}`}
      style={
        expanded
          ? { height: preferences.environmentHeight, maxHeight: '45vh' }
          : undefined
      }
    >
      <div className="environment-heading">
        <button onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
          {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          设备与环境
          {connectedHosts.length > 0 && (
            <span className="connection-count">{connectedHosts.length}</span>
          )}
        </button>
        {projectNavigation && (
          <button
            className="icon-button"
            aria-label="添加环境项目"
            title="添加项目"
            disabled={kind === 'wsl' && !environments?.wslDistributions.length}
            onClick={() => onAdd(kind, environments?.wslDistributions[0])}
          >
            <Plus size={14} />
          </button>
        )}
      </div>
      {expanded && (
        <>
          <div className="environment-tabs" role="tablist">
            <button
              role="tab"
              aria-selected={kind === 'ssh'}
              onClick={() => setKind('ssh')}
            >
              SSH
            </button>
            <button
              role="tab"
              aria-selected={kind === 'wsl'}
              onClick={() => setKind('wsl')}
            >
              WSL
            </button>
            <button
              role="tab"
              aria-selected={kind === 'local'}
              onClick={() => setKind('local')}
            >
              本地
            </button>
          </div>
          <div className="environment-list">
            {kind === 'ssh' ? (
              (inventory?.hosts ?? []).map((host) => {
                const sessions = byHost(host.id),
                  online = sessions.some(([, s]) => s.status === 'connected'),
                  sample = metrics[host.id],
                  fresh =
                    online &&
                    sample &&
                    sample.memoryTotal > 0 &&
                    Date.now() - sample.at < 25000;
                return (
                  <div className="environment-host" key={host.id}>
                    <div className="environment-host-row">
                      <Server size={14} />
                      <span>{host.name}</span>
                      <i
                        className={`state-dot ${online ? 'online' : sessions.length ? 'connecting' : ''}`}
                      />
                      <button
                        className="icon-button environment-power"
                        title={sessions.length ? '断开连接' : '连接'}
                        aria-label={`${sessions.length ? '断开' : '连接'} ${host.name}`}
                        disabled={!desktop}
                        onClick={() =>
                          sessions.length
                            ? sessions.forEach(([id]) => disconnectTerminal(id))
                            : onConnect(host)
                        }
                      >
                        <Power size={13} />
                      </button>
                    </div>
                    {online && (
                      <div
                        className="resource-line"
                        title={sample?.error ?? '通过 SSH 采集的 CPU / 内存'}
                      >
                        {fresh ? (
                          <>
                            <span>CPU {sample.cpuPercent.toFixed(1)}%</span>
                            <span>
                              RAM {(sample.memoryUsed / 1073741824).toFixed(1)}{' '}
                              / {(sample.memoryTotal / 1073741824).toFixed(1)}G
                            </span>
                          </>
                        ) : (
                          <span>
                            {sample?.error ? '指标不可用' : '采集指标…'}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            ) : kind === 'wsl' ? (
              <>
                {environments?.wslDistributions.map((name) => (
                  <div className="environment-host-row" key={name}>
                    <Terminal size={14} />
                    <span>{name}</span>
                    {projectNavigation && (
                      <button
                        className="icon-button"
                        title="添加 WSL 项目"
                        aria-label={`添加 ${name} 项目`}
                        onClick={() => onAdd('wsl', name)}
                      >
                        <Plus size={13} />
                      </button>
                    )}
                  </div>
                ))}
                {!environments?.wslDistributions.length && (
                  <div className="empty-caption">未发现 WSL 发行版</div>
                )}
              </>
            ) : (
              <div className="environment-host-row">
                <Monitor size={14} />
                <span>{environments?.localName ?? '本机'}</span>
              </div>
            )}
            {projectNavigation &&
              projects.map((project) => (
                <div
                  className={`environment-project ${selected === project.id ? 'selected' : ''}`}
                  key={project.id}
                >
                  <button
                    onClick={() => onSelect(project.id)}
                    title={project.directory}
                  >
                    <Folder size={13} />
                    <span>{project.name}</span>
                  </button>
                  <button
                    className="icon-button"
                    title="打开项目终端"
                    aria-label={`打开 ${project.name} 终端`}
                    disabled={!desktop}
                    onClick={() => onOpenProject(project)}
                  >
                    <Terminal size={13} />
                  </button>
                </div>
              ))}
            {kind === 'ssh' && !inventory?.hosts.length && (
              <div className="empty-caption">暂无 SSH 主机</div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
