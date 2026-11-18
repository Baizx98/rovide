import { t, ui } from '../lib/i18n';
import { useEffect, useState } from 'react';
import { Activity, Pause, Play, RefreshCw } from 'lucide-react';
import { backend } from '../lib/backend';
import { usePreferences } from '../lib/ui-store';

interface Sample {
  cpuPercent: number;
  memoryUsed: number;
  memoryTotal: number;
  at: number;
}
const percentage = (value: number) => Math.min(100, Math.max(0, value));
export function MonitorPopover({ hostId }: { hostId?: string }) {
  const interval = usePreferences((s) => s.monitorInterval);
  const showHistory = usePreferences((s) => s.monitorHistory);
  const language = usePreferences((s) => s.language);
  const [history, setHistory] = useState<Sample[]>([]);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    setHistory([]);
    setError('');
    setPaused(false);
  }, [hostId]);
  useEffect(() => {
    if (!hostId || paused) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        const value = await backend.metrics(hostId);
        if (
          !Number.isFinite(value.cpuPercent) ||
          !Number.isFinite(value.memoryUsed) ||
          !Number.isFinite(value.memoryTotal) ||
          value.memoryTotal <= 0
        )
          throw Error(
            ui(
              'The host returned an invalid resource sample.',
              '主机返回了无效的资源采样。',
            ),
          );
        if (!cancelled) {
          setHistory((old) =>
            [...old, { ...value, at: Date.now() }].slice(-30),
          );
          setError('');
        }
      } catch (error) {
        if (!cancelled) setError(String(error));
      } finally {
        if (!cancelled) timer = setTimeout(load, interval * 1000);
      }
    };
    void load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [hostId, interval, retry, paused]);
  if (!hostId)
    return (
      <div className="status-empty">
        <Activity size={28} />
        <strong>{ui('Choose a host', '选择一台主机')}</strong>
        <p>{t('选择一个 SSH 终端以查看所在主机的状态。')}</p>
      </div>
    );
  const sample = history.at(-1);
  const metrics = sample
    ? [
        {
          label: 'CPU',
          value: percentage(sample.cpuPercent),
          detail: t('处理器占用'),
          values: history.map((item) => percentage(item.cpuPercent)),
        },
        {
          label: t('内存'),
          value: percentage((sample.memoryUsed / sample.memoryTotal) * 100),
          detail:
            (sample.memoryUsed / 1024 ** 3).toFixed(1) +
            ' / ' +
            (sample.memoryTotal / 1024 ** 3).toFixed(1) +
            ' GiB',
          values: history.map((item) =>
            percentage((item.memoryUsed / item.memoryTotal) * 100),
          ),
        },
      ]
    : [];
  return (
    <div className="resource-dashboard">
      <div className="resource-toolbar">
        <span
          className="status-state-badge"
          data-state={
            paused
              ? 'idle'
              : error
                ? 'error'
                : sample
                  ? 'connected'
                  : 'connecting'
          }
        >
          {paused
            ? ui('Paused', '已暂停')
            : error
              ? ui('Sample unavailable', '采样不可用')
              : sample
                ? ui('Live', '实时')
                : ui('Sampling…', '采集中…')}
        </span>
        <button
          aria-label={
            paused
              ? ui('Resume monitoring', '继续监控')
              : ui('Pause monitoring', '暂停监控')
          }
          onClick={() => setPaused(!paused)}
        >
          {paused ? <Play size={13} /> : <Pause size={13} />}
        </button>
        <button
          aria-label={t('刷新')}
          onClick={() => {
            setPaused(false);
            setRetry((n) => n + 1);
          }}
        >
          <RefreshCw size={13} />
        </button>
      </div>
      {error && (
        <div className="resource-error" role="alert">
          <span>{error}</span>
          <button onClick={() => setRetry((n) => n + 1)} disabled={paused}>
            {t('重试')}
          </button>
        </div>
      )}
      {!sample && !error && (
        <div className="resource-loading" role="status">
          {t('正在采集主机状态…')}
        </div>
      )}
      <div className="resource-grid">
        {metrics.map((metric) => (
          <section className="resource-card" key={metric.label}>
            <div className="resource-card-top">
              <strong>{metric.label}</strong>
              <span>
                {metric.value.toFixed(1)}
                <small>%</small>
              </span>
            </div>
            <div
              className="resource-gauge"
              role="meter"
              aria-label={metric.label}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={metric.value}
              style={
                {
                  '--resource-progress': metric.value + '%',
                } as React.CSSProperties
              }
            >
              <span />
            </div>
            <small>{metric.detail}</small>
            {showHistory && metric.values.length >= 4 && (
              <svg
                viewBox="0 0 200 52"
                preserveAspectRatio="none"
                role="img"
                aria-label={metric.label + ' ' + ui('recent trend', '最近趋势')}
              >
                <path
                  className="resource-chart-grid"
                  d="M0 10H200 M0 26H200 M0 42H200"
                />
                <polyline
                  fill="none"
                  points={metric.values
                    .map(
                      (value, i) =>
                        ((history[i].at - history[0].at) /
                          Math.max(1, sample!.at - history[0].at)) *
                          200 +
                        ',' +
                        (48 - value * 0.44),
                    )
                    .join(' ')}
                />
              </svg>
            )}
            {showHistory && metric.values.length < 4 && (
              <p className="resource-history-hint">
                {ui('Collecting trend samples', '正在积累趋势采样')} ·{' '}
                {metric.values.length}/4
              </p>
            )}
          </section>
        ))}
      </div>
      {sample && (
        <p className="resource-updated">
          {ui('Updated', '更新于')}{' '}
          {new Date(sample.at).toLocaleTimeString(language)} · {interval}
          {ui('s interval', ' 秒间隔')} · {history.length}
          {ui(' samples', ' 个采样')}
        </p>
      )}
      {showHistory && history.length > 0 && (
        <details className="resource-sample-table">
          <summary>{ui('View sample values', '查看采样数据')}</summary>
          <table>
            <thead>
              <tr>
                <th>{ui('Time', '时间')}</th>
                <th>CPU</th>
                <th>{t('内存')}</th>
              </tr>
            </thead>
            <tbody>
              {history
                .slice()
                .reverse()
                .map((item) => (
                  <tr key={item.at}>
                    <td>{new Date(item.at).toLocaleTimeString(language)}</td>
                    <td>{item.cpuPercent.toFixed(1)}%</td>
                    <td>
                      {((item.memoryUsed / item.memoryTotal) * 100).toFixed(1)}%
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </details>
      )}
    </div>
  );
}
