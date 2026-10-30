import { useEffect, useState } from 'react';
import { backend } from '../lib/backend';
export function MonitorPopover({ hostId }: { hostId?: string }) {
  const [sample, setSample] = useState<{
    cpuPercent: number;
    memoryUsed: number;
    memoryTotal: number;
  }>();
  const [error, setError] = useState(''),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    setSample(undefined);
    setError('');
    const load = async () => {
      if (!hostId) return;
      try {
        const value = await backend.metrics(hostId);
        if (!cancelled) {
          setSample(value);
          setError('');
        }
      } catch (e) {
        if (!cancelled) setError(String(e));
      } finally {
        if (!cancelled) timer = setTimeout(load, 5000);
      }
    };
    void load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [hostId, retry]);
  if (!hostId)
    return <p className="muted">选择一个 SSH 终端以查看所在主机的状态。</p>;
  return (
    <div className="monitor-summary">
      {error ? (
        <div role="alert">
          <p>{error}</p>
          <button onClick={() => setRetry((v) => v + 1)}>重试</button>
        </div>
      ) : !sample ? (
        <p>正在采集主机状态…</p>
      ) : (
        <>
          {[
            { label: 'CPU', value: sample.cpuPercent, detail: '处理器占用' },
            {
              label: '内存',
              value: sample.memoryTotal
                ? (sample.memoryUsed / sample.memoryTotal) * 100
                : 0,
              detail: `${(sample.memoryUsed / 1024 ** 3).toFixed(1)} / ${(sample.memoryTotal / 1024 ** 3).toFixed(1)} GiB`,
            },
          ].map((item) => (
            <div className="monitor-meter" key={item.label}>
              <div>
                <strong>{item.label}</strong>
                <span>{item.value.toFixed(1)}%</span>
              </div>
              <meter min={0} max={100} value={item.value} />
              <small>{item.detail}</small>
            </div>
          ))}
          <p className="muted">面板打开时每 5 秒采集 · SSH 实时数据</p>
        </>
      )}
    </div>
  );
}
