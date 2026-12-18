import { useEffect, useState, type ReactNode } from 'react';
import { backend, type HostMetrics } from '../lib/backend';
import { ui } from '../lib/i18n';

const pending = new Map<string, Promise<HostMetrics>>();
function sample(hostId: string) {
  const existing = pending.get(hostId);
  if (existing) return existing;
  const request = backend.metrics(hostId).finally(() => pending.delete(hostId));
  pending.set(hostId, request);
  return request;
}

export function useHostMetrics(hostId: string | undefined, interval: number) {
  const [state, setState] = useState<{
    hostId: string;
    samples: HostMetrics[];
    error?: string;
  }>();
  useEffect(() => {
    if (!hostId) {
      setState(undefined);
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    let delay = interval * 1000;
    const load = async () => {
      try {
        const value = await sample(hostId);
        if (!cancelled)
          setState((previous) => ({
            hostId,
            samples: [
              ...(previous?.hostId === hostId ? previous.samples : []),
              value,
            ].slice(-24),
          }));
        delay = interval * 1000;
      } catch (error) {
        delay = Math.max(30000, interval * 1000);
        if (!cancelled) setState({ hostId, samples: [], error: String(error) });
      } finally {
        if (!cancelled) timer = setTimeout(load, delay);
      }
    };
    void load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [hostId, interval]);
  return state?.hostId === hostId ? state : undefined;
}

export function bytes(value: number) {
  if (value < 1024) return value + ' B';
  const units = ['KiB', 'MiB', 'GiB', 'TiB', 'PiB'];
  const index = Math.min(
    units.length - 1,
    Math.floor(Math.log2(value) / 10) - 1,
  );
  return Number((value / 1024 ** (index + 1)).toFixed(1)) + ' ' + units[index];
}

export const rate = (value: number) => bytes(value) + '/s';

function ResourceList({
  title,
  items,
}: {
  title: string;
  items: { id: string; label: string; value: ReactNode; detail?: string }[];
}) {
  return (
    <section className="resource-list">
      <h3>{title}</h3>
      {items.length ? (
        <dl>
          {items.map(({ id, label, value, detail }) => (
            <div key={id}>
              <dt title={detail}>
                {label}
                {detail && <small>{detail}</small>}
              </dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="muted">{ui('Unavailable', '暂无数据')}</p>
      )}
    </section>
  );
}

export function HostResources({
  metrics,
  history,
  compact = false,
}: {
  compact?: boolean;
  metrics: HostMetrics;
  history: HostMetrics[];
}) {
  const metricsHistory = [
    {
      label: 'CPU',
      select: (sample: HostMetrics) => sample.cpuPercent,
      value: metrics.cpuPercent.toFixed(1) + '%',
    },
    {
      label: ui('Memory', '内存'),
      select: (sample: HostMetrics) =>
        (100 * sample.memoryUsed) / sample.memoryTotal,
      value: bytes(metrics.memoryUsed) + ' / ' + bytes(metrics.memoryTotal),
    },
  ];
  const gpu = (m: HostMetrics) =>
    Math.max(0, ...m.gpus.map((g) => g.percent ?? 0));
  if (metrics.gpus.some((g) => g.percent != null))
    metricsHistory.push({
      label: 'GPU',
      select: gpu,
      value: gpu(metrics) + '%',
    });
  if (metrics.latency != null)
    metricsHistory.push({
      label: 'SSH 耗时',
      select: (m) => Math.min(100, (m.latency ?? 0) / 10),
      value: metrics.latency + ' ms',
    });
  return (
    <>
      <div className="resource-grid">
        {metricsHistory.map(({ label, select, value }) => (
          <section className="resource-card" key={label}>
            <div className="resource-card-top">
              <strong>{label}</strong>
              <span>{value}</span>
            </div>
            <meter
              min={0}
              max={100}
              value={select(metrics)}
              aria-label={label}
            />
            {history.length > 1 && (
              <svg
                viewBox="0 0 200 44"
                preserveAspectRatio="none"
                role="img"
                aria-label={label + ui(' recent trend', '近期趋势')}
              >
                <polyline
                  fill="none"
                  points={history
                    .map(
                      (sample, i) =>
                        (i * 200) / (history.length - 1) +
                        ',' +
                        (42 - 0.4 * select(sample)),
                    )
                    .join(' ')}
                />
              </svg>
            )}
          </section>
        ))}
      </div>
      {!compact && (
        <>
          <ResourceList
            title="系统"
            items={[
              {
                id: 'boot',
                label: '开机时间',
                value: new Date(
                  (metrics.clock - metrics.uptime) * 1000,
                ).toLocaleString(),
              },
              {
                id: 'up',
                label: '运行时长',
                value:
                  Math.floor(metrics.uptime / 86400) +
                  ' 天 ' +
                  Math.floor((metrics.uptime / 3600) % 24) +
                  ' 小时',
              },
              {
                id: 'load',
                label: '负载 1/5/15',
                value: metrics.loads.map((n) => n.toFixed(2)).join(' · '),
              },
            ]}
          />
          <ResourceList
            title="登录会话"
            items={metrics.users.map((v, i) => ({
              id: String(i),
              label: v,
              value: '',
            }))}
          />
          <ResourceList
            title="GPU 进程 · PID / 程序 / 显存"
            items={metrics.processes.map((v, i) => ({
              id: String(i),
              label: v,
              value: '',
            }))}
          />
          <ResourceList
            title="GPU"
            items={metrics.gpus.map((gpu) => ({
              id: gpu.id,
              label: gpu.id + ' · ' + gpu.name,
              detail: gpu.detail,
              value: gpu.percent == null ? '—' : gpu.percent + '%',
            }))}
          />
          <ResourceList
            title={ui('Mounts', '挂载盘')}
            items={metrics.mounts.map((mount) => ({
              id: mount.device + ' ' + mount.mount,
              label: mount.mount,
              detail: mount.device + ' · 已用 ' + bytes(mount.used),
              value:
                bytes(mount.available) +
                ' / ' +
                bytes(mount.total) +
                ui(' free', ' 可用'),
            }))}
          />
          <ResourceList
            title={ui('Network', '网络')}
            items={metrics.network.map((device) => ({
              id: device.name,
              label: device.name,
              value:
                '↓ ' + rate(device.receive) + '  ↑ ' + rate(device.transmit),
            }))}
          />
          <ResourceList
            title={ui('Disk I/O', '磁盘 I/O')}
            items={metrics.disks.map((disk) => ({
              id: disk.name,
              label: disk.name,
              value:
                ui('R ', '读 ') +
                rate(disk.read) +
                ui(' · W ', ' · 写 ') +
                rate(disk.write),
            }))}
          />
        </>
      )}
    </>
  );
}
