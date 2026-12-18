import { useState, useEffect } from 'react';
import {
  Folder,
  File,
  ArrowUp,
  Download,
  Upload,
  RefreshCw,
  X,
  Activity,
  Save,
} from 'lucide-react';
import {
  backend,
  call,
  type RemoteDocument,
  type RemoteSaveResult,
  type SftpResult,
  type HostMetrics,
} from '../src/lib/backend';
import { request } from '../mobile/bridge';
import { type Session, warn, phone, message, load, save, update } from './core';

const args = (t: Session) => ({ hostId: t.spec.host!.id, route: t.spec.route });
export type DocumentTab = {
  session: Session;
  data: RemoteDocument;
  dataDraft?: string;
};
export function Files({
  t,
  edit,
  blocked,
}: {
  t: Session;
  edit: (d: DocumentTab) => void;
  blocked: boolean;
}) {
  const [data, set] = useState<SftpResult>(),
    [path, change] = useState(t.path),
    [revision, refresh] = useState(0),
    [error, fail] = useState('');
  const session = t.link?.id;
  useEffect(() => {
    if (!t.files || !t.online) return;
    let active = true;
    set(undefined);
    fail('');
    const path = t.path || '.';
    const pending = phone
      ? request<SftpResult>('files', { session, path })
      : call<SftpResult>('sftp_operation', {
          ...args(t),
          action: 'list',
          path,
        });
    pending
      .then((res) => {
        if (active) {
          set(res);
          t.path = res.path;
          change(res.path);
        }
      })
      .catch((e) => {
        if (active) fail(message(e));
      });
    return () => {
      active = false;
    };
  }, [t, t.files, t.online, session, revision]);
  function go(p: string) {
    t.files = true;
    t.path = p;
    refresh((x) => x + 1);
    update();
  }
  async function transfer(remote?: string) {
    if (phone)
      await request(remote ? 'download' : 'upload', {
        session,
        path: remote || t.path,
        name: remote?.split('/').pop(),
      });
    else {
      const localPath = await backend.pickTransferPath(!!remote);
      if (!localPath) return;
      await call('sftp_operation', {
        ...args(t),
        action: remote ? 'download' : 'upload',
        localPath,
        path:
          remote ||
          t.path.replace(/\/$/, '') + '/' + localPath.split(/[\\/]/).pop(),
      });
    }
    warn('传输完成');
    if (!remote) go(t.path);
  }
  if (!t.online) return <small>等待连接</small>;
  if (!t.files)
    return (
      <button onClick={() => go(t.path)}>
        <Folder />
        打开 SFTP
      </button>
    );
  return (
    <div className="tree">
      <div className="row tools">
        <button
          title="上一级"
          onClick={() => go(t.path.replace(/\/[^/]+\/?$/, '') || '/')}
        >
          <ArrowUp />
        </button>
        <button title="刷新" onClick={() => go(t.path)}>
          <RefreshCw />
        </button>
        <button title="上传" onClick={() => transfer().catch(warn)}>
          <Upload />
        </button>
        <button
          title="关闭 SFTP 浏览"
          onClick={() => {
            t.files = false;
            update();
          }}
        >
          <X />
        </button>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          go(path);
        }}
      >
        <input
          className="grow"
          value={path}
          onChange={(e) => change(e.target.value)}
        />
      </form>
      {error ? (
        <small className="warn">{error}</small>
      ) : !data ? (
        <small>正在读取目录…</small>
      ) : !data.entries.length ? (
        <small>空文件夹</small>
      ) : (
        data.entries.map((e) => {
          const full = e.path || data.path.replace(/\/$/, '') + '/' + e.name;
          return (
            <div className="row" key={e.name}>
              <button
                className={e.directory ? 'folder grow' : 'grow'}
                onClick={() => {
                  if (e.directory) go(full);
                  else if (phone) void transfer(full).catch(warn);
                  else if (blocked) warn('请先关闭已打开的文件');
                  else
                    void call<RemoteDocument>('open_remote_file', {
                      ...args(t),
                      path: full,
                    })
                      .then((data) => edit({ session: t, data }))
                      .catch(warn);
                }}
              >
                {e.directory ? <Folder /> : <File />}
                <span>{e.name}</span>
              </button>
              {!e.directory && (
                <button
                  className="download"
                  title="下载"
                  onClick={() => transfer(full).catch(warn)}
                >
                  <Download />
                </button>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}
export function Editor({
  doc,
  close,
}: {
  doc: DocumentTab;
  close: () => void;
}) {
  const [text, change] = useState(doc.dataDraft ?? doc.data.content),
    [saving, busy] = useState(false),
    [confirm, ask] = useState(false);
  const dirty = text !== doc.data.content;
  async function submit() {
    if (!dirty || saving) return;
    busy(true);
    try {
      const d = doc.data;
      const r = await call<RemoteSaveResult>('save_remote_file', {
        ...args(doc.session),
        path: d.path,
        content: text,
        bom: d.bom,
        expected: d.version,
        canonical: d.canonicalPath,
      });
      if (r.status === 'conflict') warn('远端已更改，未覆盖。' + r.reason);
      else {
        doc.data = r.document;
        warn('已保存');
        ask(false);
      }
    } catch (e) {
      warn(e);
    } finally {
      busy(false);
    }
  }
  return (
    <>
      <div className="row crumb">
        <span className="grow cut">
          {dirty ? '● ' : ''}
          {doc.data.path}
        </span>
        <button disabled={!dirty || saving} onClick={submit}>
          <Save />
          保存
        </button>
        <button
          disabled={saving}
          onClick={() => {
            if (dirty && !confirm) ask(true);
            else close();
          }}
        >
          {confirm ? '丢弃修改' : '关闭'}
        </button>
      </div>
      <div className="paper">
        <textarea
          spellCheck={false}
          value={text}
          onChange={(e) => {
            change(e.target.value);
            doc.dataDraft = e.target.value;
            ask(false);
          }}
          onKeyDown={(e) => {
            if (e.ctrlKey && e.code === 'KeyS') {
              e.preventDefault();
              void submit();
            }
          }}
        />
      </div>
    </>
  );
}
const fmt = (b: number) =>
  b >= 1073741824
    ? (b / 1073741824).toFixed(1) + ' G'
    : b >= 1048576
      ? (b / 1048576).toFixed(1) + ' M'
      : Math.round(b / 1024) + ' K';
const pct = (p: number) => Math.round(p) + '%';
export function useMetrics(t?: Session) {
  const id = t?.spec.host?.id,
    session = t?.link?.id;
  const [probeEpoch, trigger] = useState(0),
    [stamp, time] = useState(''),
    [proxyErr, proxyError] = useState('');
  const [samples, set] = useState<HostMetrics[]>([]),
    [err, fail] = useState(''),
    [port, change] = useState(''),
    [socks, toggle] = useState(false),
    [results, show] = useState<string[]>([]),
    [busy, testing] = useState(false);
  useEffect(() => {
    let active = true,
      timer = 0;
    set([]);
    fail('');
    show([]);
    time('');
    proxyError('');
    testing(false);
    const pref = load('proxy:' + id, { port: '', socks: false });
    change(pref.port);
    toggle(pref.socks);
    if (!t || !id || !t.online) return;
    const poll = async () => {
      try {
        if (!document.hidden) {
          const m = await (phone
            ? request<HostMetrics>('metrics', { session })
            : call<HostMetrics>('sample_host', args(t)));
          if (active) {
            set((s) => s.slice(-29).concat(m));
            fail('');
          }
        }
      } catch (e) {
        if (active) fail(message(e));
      } finally {
        if (active) timer = window.setTimeout(poll, 6000);
      }
    };
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [t, id, t?.online, session]);
  useEffect(() => {
    let live = true,
      timer = 0;
    const pref = load('proxy:' + id, { port: '', socks: false });
    if (
      !t?.online ||
      !session ||
      !id ||
      !pref.port ||
      pref.port !== port ||
      pref.socks !== socks
    )
      return;
    const run = async () => {
      if (!document.hidden) {
        testing(true);
        try {
          const payload = { port: +pref.port, socks: pref.socks };
          const rows = await (phone
            ? request<string[]>('probe', { session, ...payload })
            : call<string[]>('probe_sites', { ...args(t), ...payload }));
          if (live) {
            show(rows);
            proxyError('');
            time(new Date().toLocaleTimeString());
          }
        } catch (e) {
          if (live) {
            show([]);
            proxyError(message(e));
          }
        } finally {
          if (live) testing(false);
        }
      }
      if (live) timer = window.setTimeout(run, 60000);
    };
    void run();
    return () => {
      live = false;
      clearTimeout(timer);
      testing(false);
    };
  }, [t, id, session, t?.online, port, socks, probeEpoch]);
  function probe() {
    if (!t?.online || !id) return warn('请连接主机');
    if (port && (!/^\d+$/.test(port) || +port < 1 || +port > 65535))
      return warn('端口应为 1 到 65535 的整数');
    save('proxy:' + id, { port, socks });
    proxyError('');
    time('');
    trigger((v) => v + 1);
  }
  return {
    stamp,
    proxyErr,
    samples,
    data: samples.at(-1),
    err,
    port,
    change: (v: string) => {
      change(v);
      show([]);
    },
    socks,
    toggle: (v: boolean) => {
      toggle(v);
      show([]);
    },
    probe,
    busy,
    results,
  };
}
type Stats = ReturnType<typeof useMetrics>;
function Proxy({ s }: { s: Stats }) {
  return (
    <div className="proxy32">
      <h3>
        代理连通性{' '}
        <small>
          {s.busy ? '检测中' : s.results.length ? s.stamp : '每分钟检测'}
        </small>
      </h3>
      <div className="row tools">
        <select
          aria-label="代理类型"
          value={+s.socks}
          onChange={(e) => s.toggle(!!+e.target.value)}
        >
          <option value={0}>HTTP</option>
          <option value={1}>SOCKS5</option>
        </select>
        <input
          aria-label="代理端口"
          className="grow"
          value={s.port}
          placeholder="端口"
          onChange={(e) => s.change(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') s.probe();
          }}
        />
        <button
          className="on"
          disabled={s.busy}
          title="保存端口并立即检测，清空端口后保存可停用"
          onClick={s.probe}
        >
          {s.port ? '检测' : '停用'}
        </button>
      </div>
      {s.results.length ? (
        <div className="sites32">
          {['Google', 'GitHub', 'PyPI'].map((name, i) => {
            const [status, sec] = (s.results[i] || '').split(' ');
            const ok = /^[23]/.test(status);
            return (
              <div key={name} title={'HTTP ' + status}>
                <span>{name}</span>
                <b className={ok ? 'good' : 'warn'}>
                  {ok ? Math.round(+sec * 1000) + ' ms' : '失败'}
                </b>
              </div>
            );
          })}
        </div>
      ) : (
        <small>
          {s.proxyErr || '在主机上通过指定端口检测 Google、GitHub 和 PyPI。'}
        </small>
      )}
    </div>
  );
}
function Trend({ values }: { values: number[] }) {
  return (
    <svg viewBox="0 0 100 28" preserveAspectRatio="none">
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        points={values
          .map((v, i) =>
            [100 - (values.length - 1 - i) * 3.4, 26 - v * 0.24].join(','),
          )
          .join(' ')}
      />
      <circle
        r="2"
        fill="#5545d7"
        cx="98"
        cy={26 - (values.at(-1) || 0) * 0.24}
      />
    </svg>
  );
}
function Meter({ n }: { n: number }) {
  return (
    <div className="meter">
      <i style={{ width: Math.min(100, n || 0) + '%' }} />
    </div>
  );
}
function Charts({ s }: { s: Stats }) {
  return (
    <>
      {[
        ['CPU', s.samples.map((m) => m.cpuPercent)],
        ['内存', s.samples.map((m) => (100 * m.memoryUsed) / m.memoryTotal)],
      ].map(([label, values]) => (
        <div className="stat" key={String(label)}>
          <b>{String(label)}</b>
          <Trend values={values as number[]} />
          <code>{pct(Number(values.at(-1)))}</code>
        </div>
      ))}
    </>
  );
}
export function Mini({
  stats: s,
  expand,
}: {
  stats: Stats;
  expand: () => void;
}) {
  return (
    <>
      {s.data ? (
        <div className="minigrid">
          <Charts s={s} />
        </div>
      ) : (
        <small>{s.err || '暂无样本'}</small>
      )}
      <Proxy s={s} />
      <button className="on" onClick={expand}>
        展开主机监控
      </button>
    </>
  );
}
export function Monitor({
  stats: s,
  t,
  close,
}: {
  stats: Stats;
  t?: Session;
  close: () => void;
}) {
  const m = s.data;

  const ports = m?.network || [],
    disks = m?.disks || [];
  const totals = (items: number[]) =>
    fmt(items.reduce((n, v) => n + v, 0)) + 'B/s';
  const rate = (name: string, a: string, b: string) => (
    <div key={name} className="rate32">
      <span className="cut" title={name}>
        {name}
      </span>
      <code>{a}</code>
      <code>{b}</code>
    </div>
  );
  const vols = [...(m?.mounts || [])].sort(
    (a, b) => b.used / b.total - a.used / a.total,
  );
  function mount(v: HostMetrics['mounts'][number]) {
    const n = (v.used / v.total) * 100;
    return (
      <div
        className={'vol32 ' + (n >= 90 ? 'critical' : '')}
        key={v.mount + v.device}
        title={v.device + ' · 可用 ' + fmt(v.available) + 'B'}
      >
        <div className="row">
          <b className="grow cut">{v.mount}</b>
          <code>
            {fmt(v.used)} / {fmt(v.total)}
          </code>
          <strong>{pct(n)}</strong>
        </div>
        <Meter n={n} />
      </div>
    );
  }
  return (
    <aside className="monitor reveal">
      <div className="panel-head">
        <b className="row">
          <Activity />
          主机监控
        </b>
        <button title="收起监控" onClick={close}>
          <X />
        </button>
      </div>
      {s.err && <div className="section warn">{s.err}</div>}
      {!m ? (
        <div className="section">
          <small>
            {t?.online && t.spec.host
              ? '正在读取 Linux 主机指标…'
              : '连接远程主机后显示实时指标'}
          </small>
        </div>
      ) : (
        <>
          <section className="section summary32">
            <h3>
              <span className="cut">{t?.spec.host?.name}</span>
              <small>{m.latency ?? '—'} ms</small>
            </h3>
            <Charts s={s} />
            <div className="row spread">
              <small>内存</small>
              <code>
                {fmt(m.memoryUsed)} / {fmt(m.memoryTotal)}
              </code>
            </div>
            <div className="row spread">
              <small>平均负载</small>
              <code>{m.loads.map((n) => n.toFixed(2)).join('　')}</code>
            </div>
          </section>
          {m.gpus.length > 0 && (
            <section className="section">
              <h3>
                GPU <small>{m.gpus.length} 张</small>
              </h3>
              {m.gpus.map((g, i) => (
                <div className="gpu32" key={g.id}>
                  <div className="row">
                    <b>GPU {g.id.split(':')[1] || i}</b>
                    <span className="grow cut dim">{g.name}</span>
                  </div>
                  <div className="row spread">
                    <small>计算占用</small>
                    <code>{g.percent == null ? '—' : pct(g.percent)}</code>
                  </div>
                  <Meter n={g.percent || 0} />
                  <div className="row spread">
                    <small>显存</small>
                    <code>
                      {g.total && g.used != null
                        ? (g.used / 1024).toFixed(1) +
                          ' / ' +
                          (g.total / 1024).toFixed(1) +
                          ' GiB'
                        : '—'}
                    </code>
                  </div>
                  {g.total && g.used != null ? (
                    <Meter n={(100 * g.used) / g.total} />
                  ) : null}
                  {g.users?.length ? (
                    g.users.map((u) => (
                      <div className="row spread user32" key={u.name}>
                        <span>{u.name}</span>
                        <code>
                          {u.mib ? (u.mib / 1024).toFixed(2) + ' GiB' : '—'}
                        </code>
                      </div>
                    ))
                  ) : (
                    <small>未检测到计算用户</small>
                  )}
                </div>
              ))}
            </section>
          )}
          <section className="section">
            <h3>
              挂载与容量 <small>已用 / 总量</small>
            </h3>
            {vols.slice(0, 3).map(mount)}
            {vols.length > 3 && (
              <details>
                <summary>其余 {vols.length - 3} 个挂载点</summary>
                {vols.slice(3).map(mount)}
              </details>
            )}
          </section>
          <section className="section">
            <h3>
              网络与磁盘 <small>实时速率</small>
            </h3>
            <div className="iorow32">
              {rate('网络', '↓ 接收', '↑ 发送')}
              {rate(
                '合计',
                totals(ports.map((n) => n.receive)),
                totals(ports.map((n) => n.transmit)),
              )}
            </div>
            <div className="iorow32">
              {rate('磁盘', '读取', '写入')}
              {rate(
                '合计',
                totals(disks.map((n) => n.read)),
                totals(disks.map((n) => n.write)),
              )}
            </div>
            <details>
              <summary>网卡与设备明细</summary>
              {ports.map((n) =>
                rate(n.name, fmt(n.receive) + 'B/s', fmt(n.transmit) + 'B/s'),
              )}
              {disks.map((n) =>
                rate(n.name, fmt(n.read) + 'B/s', fmt(n.write) + 'B/s'),
              )}
            </details>
          </section>
          <section className="section">
            <h3>
              系统 <small>运行 {Math.floor(m.uptime / 3600)} 小时</small>
            </h3>
            <small>
              开机于 {new Date((m.clock - m.uptime) * 1000).toLocaleString()}
            </small>
            <details>
              <summary>登录会话 · {m.users.length}</summary>
              {m.users.map((x, i) => (
                <small key={i}>{x}</small>
              ))}
            </details>
          </section>
        </>
      )}
      {t?.spec.host && t.online && (
        <section className="section">
          <Proxy s={s} />
        </section>
      )}
    </aside>
  );
}
