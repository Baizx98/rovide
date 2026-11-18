import { t } from '../lib/i18n';
import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Power } from 'lucide-react';
import {
  backend,
  desktop,
  type Host,
  type HostInventory,
} from '../lib/backend';
import { usePreferences } from '../lib/ui-store';
import { HostIcon } from './HostIdentity';
import { useEnvironmentConnections } from '../lib/environment-connections';
export interface EnvironmentInventory {
  localName: string;
  localHome: string;
  wslDistributions: string[];
}
export function EnvironmentPanel({
  inventory,
  environments,
  visible = true,
}: {
  inventory?: HostInventory;
  environments?: EnvironmentInventory;
  visible?: boolean;
}) {
  const preferences = usePreferences();
  const [expanded, setExpanded] = useState(true),
    [error, setError] = useState('');
  const { connections, setConnections } = useEnvironmentConnections();
  const [metrics, setMetrics] = useState<
    Record<
      string,
      { cpuPercent: number; memoryUsed: number; memoryTotal: number }
    >
  >({});
  useEffect(() => {
    if (!desktop || !visible) return;
    let alive = true,
      pending = false;
    const refresh = async () => {
      if (pending) return;
      pending = true;
      try {
        const next = await backend.environmentConnections();
        if (alive) setConnections(next);
      } catch (e) {
        if (alive) setError(String(e));
      } finally {
        pending = false;
      }
    };
    void refresh();
    const timer = setInterval(refresh, 2000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [visible]);
  const connected = connections
    .filter((c) => c.status === 'connected')
    .map((c) => c.id)
    .sort()
    .join('|');
  useEffect(() => {
    if (!desktop || !visible) return;
    let alive = true,
      pending = false;
    const sample = async () => {
      if (pending) return;
      pending = true;
      await Promise.allSettled(
        connected
          .split('|')
          .filter((id) => id.startsWith('ssh:'))
          .map(async (id) => {
            try {
              const value = await backend.metrics(id.slice(4));
              if (alive) setMetrics((s) => ({ ...s, [id]: value }));
            } catch {
              if (alive)
                setMetrics((s) => {
                  const next = { ...s };
                  delete next[id];
                  return next;
                });
            }
          }),
      );
      pending = false;
    };
    void sample();
    const timer = setInterval(sample, 15000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [connected, visible]);
  const rows = [
    ...(inventory?.hosts ?? []).map((host) => ({
      id: 'ssh:' + host.id,
      kind: 'ssh' as const,
      target: host.id,
      name: host.name,
      host,
    })),
    ...(environments?.wslDistributions ?? []).map((name) => ({
      id: 'wsl:' + name,
      kind: 'wsl' as const,
      target: name,
      name: 'WSL ' + name,
      host: {
        id: 'wsl:' + name,
        name,
        target: name,
        tags: ['wsl'],
        source: 'app',
        username: null,
        port: null,
        identityFile: null,
        group: '',
      } as Host,
    })),
  ].sort(
    (a, b) =>
      Number(connections.find((c) => c.id === b.id)?.status === 'connected') -
      Number(connections.find((c) => c.id === a.id)?.status === 'connected'),
  );
  return (
    <section
      className={'environment-section ' + (expanded ? 'expanded' : '')}
      style={
        expanded
          ? { height: preferences.environmentHeight, maxHeight: '45vh' }
          : undefined
      }
    >
      <div className="environment-heading">
        <button onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
          {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          {t('设备与环境')}
        </button>
      </div>
      {expanded && (
        <div className="environment-list">
          {rows.map((row) => {
            const state = connections.find((c) => c.id === row.id),
              online = state?.status === 'connected',
              busy = state?.status === 'connecting',
              sample = metrics[row.id];
            return (
              <div
                className="environment-host"
                key={row.id}
                title={state?.message || row.name}
              >
                <div className="environment-host-row">
                  <HostIcon host={row.host} size={16} />
                  <span>{row.name}</span>
                  <i
                    className={
                      'state-dot ' +
                      (online ? 'online' : busy ? 'connecting' : '')
                    }
                  />
                  <button
                    className="icon-button"
                    disabled={!desktop}
                    title={
                      online || busy
                        ? t('断开环境连接')
                        : t(
                            '连接环境（使用 SSH Agent 或密钥；首次连接请先在 Vault 确认主机指纹）',
                          )
                    }
                    aria-label={`${online || busy ? t('断开') : t('连接')} ${row.name}`}
                    onClick={async () => {
                      setError('');
                      try {
                        if (online || busy)
                          await backend.disconnectEnvironment(row.id);
                        else
                          await backend.connectEnvironment(
                            row.kind,
                            row.target,
                          );
                        setConnections(await backend.environmentConnections());
                      } catch (e) {
                        setError(String(e));
                      }
                    }}
                  >
                    <Power size={13} />
                  </button>
                </div>
                <div className="resource-line">
                  {online ? (
                    sample ? (
                      <span>
                        CPU {sample.cpuPercent.toFixed(0)}% · RAM{' '}
                        {(
                          (sample.memoryUsed / sample.memoryTotal) *
                          100
                        ).toFixed(0)}
                        %
                      </span>
                    ) : (
                      <span>{t('已连接')}</span>
                    )
                  ) : busy ? (
                    <span>{t('连接中…')}</span>
                  ) : state?.status === 'error' ? (
                    <span>{t('连接失败 · 点击重试')}</span>
                  ) : null}
                </div>
              </div>
            );
          })}
          {!rows.length && (
            <div className="empty-caption">{t('暂无远程环境')}</div>
          )}
          {error && (
            <div className="environment-error" role="alert">
              {error}
              <button onClick={() => setError('')} aria-label={t('关闭错误')}>
                ×
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
