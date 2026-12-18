import { useState, useEffect } from 'react';
import { call, type HostMetrics } from '../lib/backend';
import { HostResources } from './HostResources';
import { X } from 'lucide-react';
const cache = new Map<
  string,
  { port: string; socks: boolean; results?: string[]; time?: string }
>();
export function useProxyResult(id?: string) {
  const [, refresh] = useState(0);
  useEffect(() => {
    const changed = () => refresh((n) => n + 1);
    window.addEventListener('rovide:probe', changed);
    return () => window.removeEventListener('rovide:probe', changed);
  }, []);
  const data = id ? cache.get(id) : undefined;
  if (!data?.results) return '未测';
  const count = data.results.filter((x) => /^[23][0-9]{2} /.test(x)).length;
  return count === 3 ? '正常' : count === 0 ? '异常' : count + '/3';
}
export function Diagnostics({ hostId }: { hostId: string }) {
  const [config, update] = useState(
    () =>
      cache.get(hostId) ?? {
        port: '7890',
        socks: false,
        results: undefined,
        time: undefined,
      },
  );
  useEffect(() => {
    const changed = () => {
      const v = cache.get(hostId);
      if (v) update(v);
    };
    window.addEventListener('rovide:probe', changed);
    return () => window.removeEventListener('rovide:probe', changed);
  }, [hostId]);
  const [busy, setBusy] = useState(false),
    [error, fail] = useState('');
  const probe = async () => {
    setBusy(true);
    fail('');
    try {
      const results = await call<string[]>('probe_sites', {
        hostId,
        port: Number(config.port),
        socks: config.socks,
      });
      const next = {
        ...config,
        results,
        time: new Date().toLocaleTimeString(),
      };
      cache.set(hostId, next);
      window.dispatchEvent(new Event('rovide:probe'));
    } catch (e) {
      cache.set(hostId, { ...config, results: undefined });
      window.dispatchEvent(new Event('rovide:probe'));
      fail(String(e) || '无法验证代理，请检查 SSH 和 curl');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="outbound">
      <h3>远端代理 · 127.0.0.1</h3>
      <div>
        <select
          aria-label="代理类型"
          disabled={busy}
          value={config.socks ? 'SOCKS5' : 'HTTP'}
          onChange={(e) =>
            update({
              ...config,
              socks: e.target.value === 'SOCKS5',
              results: undefined,
            })
          }
        >
          <option>HTTP</option>
          <option>SOCKS5</option>
        </select>
        <input
          aria-label="代理端口"
          disabled={busy}
          type="number"
          value={config.port}
          min="1"
          max="65535"
          onChange={(e) =>
            update({ ...config, port: e.target.value, results: undefined })
          }
        />
        <button
          disabled={
            busy ||
            !Number.isInteger(+config.port) ||
            +config.port < 1 ||
            +config.port > 65535
          }
          onClick={probe}
        >
          {busy ? '检测中…' : '检测三站'}
        </button>
      </div>
      {['Google', 'GitHub', 'PyPI'].map((name, i) => {
        const results = config.results,
          [status, time] = results?.[i]?.split(' ') ?? [],
          ms = Number(time) * 1000;
        const ok = +status >= 200 && +status < 400;
        return (
          <div key={name}>
            <span>{name}</span>
            <meter value={ok ? Math.min(3000, ms) : 0} max="3000" />
            <span>
              {!results
                ? '未检测'
                : ok
                  ? Math.round(ms) + ' ms'
                  : +status
                    ? 'HTTP ' + status
                    : '不可达'}
            </span>
          </div>
        );
      })}
      {error && <p role="alert">{error}</p>}
      <small>
        {config.results ? config.time + ' · ' : ''}
        仅手动经远端代理访问上述站点，需 curl。
      </small>
    </section>
  );
}
export function ResourcePanel({
  hostId,
  name,
  samples,
  error,
  mini,
  close,
  expand,
}: {
  hostId: string;
  name: string;
  samples?: HostMetrics[];
  error?: string;
  mini?: boolean;
  close: () => void;
  expand?: () => void;
}) {
  const last = samples?.at(-1);
  return (
    <aside
      className={'inspector ' + (mini ? 'compact-panel' : '')}
      aria-label="主机监控"
    >
      <header>
        <strong>{name}</strong>
        <button aria-label="关闭监控" onClick={close}>
          <X size={16} />
        </button>
      </header>
      {last && samples ? (
        <HostResources metrics={last} history={samples} compact={mini} />
      ) : (
        <p>{error || '正在采集 Linux 主机指标…'}</p>
      )}
      <Diagnostics key={hostId} hostId={hostId} />
      {mini && (
        <button className="more-metrics" onClick={expand}>
          展开完整监控 →
        </button>
      )}
    </aside>
  );
}
