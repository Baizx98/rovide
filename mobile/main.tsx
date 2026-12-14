import { Fragment, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import {
  Cloud,
  Check,
  ChevronRight,
  Ellipsis,
  Radio,
  Terminal,
  Command,
  KeyRound,
  Layers,
  Pencil,
  Plus,
  ScrollText,
  Search,
  Server,
  SquareTerminal,
  X,
} from 'lucide-react';
import { request, type Host, type Session, type Vault } from './bridge';
import { Files, HostForm, SnippetForm, Sync } from './Sheets';
import Console, { terminals } from './Terminal';
import { Horizon } from '../src/components/Horizon';
import {
  endpointLabel,
  matchesHost,
  parseEndpoint,
  type Endpoint,
} from '../src/lib/quick-connect';
import './style.css';

const pages = { 主机: Server, 会话: Layers, 片段: ScrollText, 密钥: KeyRound };
type Page = keyof typeof pages;
type Sheet =
  | '主机操作'
  | '切换会话'
  | '新建连接'
  | '新增主机'
  | '编辑主机'
  | '坚果云同步'
  | '命名会话'
  | 'SFTP'
  | '断开会话'
  | '编辑片段'
  | '新增片段'
  | '插入片段'
  | '导入私钥'
  | '移除密钥';
const sameHost = (a: Host, b: Host) =>
  a.id === b.id &&
  a.username === b.username &&
  a.target === b.target &&
  a.port === b.port;
const empty: Vault = { hosts: [], keys: [], account: '', lastSync: 0 };
function App() {
  const [vault, save] = useState(empty);
  const [page, navigate] = useState<Page>('主机');
  const [sheet, show] = useState<Sheet>();
  const [locked, lock] = useState(false);
  const [query, search] = useState('');
  const [host, select] = useState<Host>();
  const [index, edit] = useState(0);
  const [sessions, set] = useState<Session[]>([]);
  const [active, open] = useState<string>();
  const [message, tell] = useState('');
  const current = sessions.find((s) => s.id === active);
  const snippets = vault.snippets ?? [];
  const [group, chooseGroup] = useState('');
  const [preset, prefill] = useState<Endpoint>();
  const seed = parseEndpoint(query);
  const names = Array.from(
    new Set(vault.hosts.map((h) => h.group).filter(Boolean)),
  ).sort();
  const visibleHosts = vault.hosts.filter(
    (h) => (!group || h.group === group) && matchesHost(h, query),
  );
  function switchTo(id: string) {
    open(id);
    show(undefined);
    requestAnimationFrame(() => terminals.get(id)?.focus());
  }
  function adjacent(offset: number) {
    const i = sessions.findIndex((s) => s.id === active);
    if (i >= 0 && sessions.length > 1)
      switchTo(sessions[(i + offset + sessions.length) % sessions.length].id);
  }
  function connect(h: Host, name = '', replace?: string) {
    const existing = name
      ? sessions.find((s) => sameHost(s.host, h) && s.name === name)
      : undefined;
    show(undefined);
    if (existing && existing.state !== '已断开' && !replace) {
      open(existing.id);
      return;
    }
    const id = crypto.randomUUID();
    set((prev) => [
      ...prev.filter((s) => s.id !== (replace ?? existing?.id)),
      { id, name, host: h, state: '连接中' },
    ]);
    open(id);
  }
  function back() {
    if (locked) return true;
    if (sheet) show(undefined);
    else if (current) {
      open(undefined);
      navigate('主机');
    } else if (page !== '主机') navigate('主机');
    else if (query) search('');
    else if (group) chooseGroup('');
    else return false;
    return true;
  }
  useEffect(() => {
    window.rovideBack = back;
  });
  useEffect(() => {
    request('overview')
      .then(save)
      .catch((e) => tell(e.message));
  }, []);
  function done(state: Vault) {
    save(state);
    show(undefined);
    search('');
    chooseGroup('');
    if (sheet === '新增主机') navigate('主机');
    if (sheet === '坚果云同步') tell('同步完成');
  }
  const addHost = (endpoint?: Endpoint) => {
    prefill(endpoint);
    select(undefined);
    show('新增主机');
  };
  function snippet(i: number) {
    edit(i);
    show(i === snippets.length ? '新增片段' : '编辑片段');
  }
  function insert(command: string) {
    if (current?.state !== '在线') return;
    // xterm emits onData synchronously. Close the sheet and restore input first.
    flushSync(() => show(undefined));
    const term = terminals.get(current.id);
    term?.paste(command);
    term?.focus();
  }
  return (
    <>
      {!current && (
        <main inert={!!sheet}>
          <header className="top">
            <span className="brand">
              <Terminal size={19} strokeWidth={3} />
            </span>
            <b>Rovide</b>
            <button className="cloud" onClick={() => show('坚果云同步')}>
              <Cloud size={18} />
              坚果云
            </button>
          </header>
          <article key={page}>
            <div className="title">
              {page === '主机' && <Horizon />}
              <div>
                <h1>{page === '主机' ? '工作台' : page}</h1>
                {page === '主机' && (
                  <small>
                    {vault.hosts.length} 台主机 ·{' '}
                    {sessions.filter((s) => s.state === '在线').length}{' '}
                    个在线会话
                  </small>
                )}
              </div>
              {page === '片段' && (
                <button onClick={() => snippet(snippets.length)}>
                  <Plus size={17} />
                  新增片段
                </button>
              )}
            </div>
            {message && (
              <button className="note wide" onClick={() => tell('')}>
                {message}
                <X size={16} />
              </button>
            )}
            {page === '主机' && (
              <>
                <form
                  className="search"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (visibleHosts.length) {
                      connect(visibleHosts[0]);
                    } else if (seed) {
                      addHost(seed);
                    }
                  }}
                >
                  <Search size={18} />
                  <input
                    type="text"
                    inputMode="text"
                    enterKeyHint="go"
                    aria-label="搜索或快速连接"
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder="搜索主机或输入 user@host:port"
                    value={query}
                    onChange={(e) => {
                      search(e.target.value);
                      chooseGroup('');
                    }}
                  />
                  {query && (
                    <button
                      type="button"
                      aria-label="清空"
                      onClick={() => search('')}
                    >
                      <X size={16} />
                    </button>
                  )}
                </form>
                {sessions.length > 0 && !query && (
                  <section>
                    <h3>继续会话</h3>
                    <div className="resume">
                      {sessions.map((s, i) => (
                        <button key={s.id} onClick={() => open(s.id)}>
                          <span className="light" data-state={s.state} />
                          <strong>{s.host.name}</strong>
                          <small>{s.name || 'SSH ' + (i + 1)}</small>
                        </button>
                      ))}
                    </div>
                  </section>
                )}
                {vault.hosts.length > 0 && (
                  <div className="group-strip">
                    {['', ...names].map((g) => (
                      <button
                        key={g}
                        aria-pressed={group === g}
                        onClick={() => chooseGroup(g)}
                      >
                        {g || '全部主机'}
                      </button>
                    ))}
                  </div>
                )}
                {visibleHosts.length > 0 ? (
                  <div className="card host-list">
                    {visibleHosts.map((h) => (
                      <div key={h.id} className="item">
                        <button className="main" onClick={() => connect(h)}>
                          <span className="badge">
                            <Server size={19} />
                            {sessions.some(
                              (s) => sameHost(s.host, h) && s.state === '在线',
                            ) && <i />}
                          </span>
                          <div className="grow">
                            <strong>{h.name}</strong>
                            <small>{endpointLabel(h)}</small>
                          </div>
                        </button>
                        <button
                          aria-label={'主机操作 ' + h.name}
                          onClick={() => {
                            select(h);
                            show('主机操作');
                          }}
                        >
                          <Ellipsis size={21} />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : seed ? (
                  <button className="primary" onClick={() => addHost(seed)}>
                    <Plus size={17} />
                    添加 {endpointLabel(seed)}
                  </button>
                ) : query ? (
                  <p>没有匹配的主机，试试 user@host:port</p>
                ) : (
                  <div className="empty">
                    <h2>连接第一台服务器</h2>
                    <p>添加 SSH 主机，或从坚果云取回已同步的主机和密钥。</p>
                    <button className="primary" onClick={() => addHost()}>
                      <Plus size={19} />
                      新建 SSH 主机
                    </button>
                    <button className="wide" onClick={() => show('坚果云同步')}>
                      <Cloud size={18} />
                      从坚果云同步
                    </button>
                  </div>
                )}
                {vault.lastSync > 0 && (
                  <small className="hint">
                    上次同步　{new Date(vault.lastSync).toLocaleString()}
                  </small>
                )}
              </>
            )}
            {page === '会话' && (
              <>
                {sessions.length === 0 ? (
                  <div className="empty">
                    <Layers />
                    <h2>没有打开的终端</h2>
                    <p>
                      从主机列表连接 SSH，或通过相同的 tmux 名称接回远程任务。
                    </p>
                    <button
                      className="primary"
                      onClick={() => navigate('主机')}
                    >
                      选择主机
                    </button>
                  </div>
                ) : (
                  <div className="card">
                    {sessions.map((s, i) => (
                      <div className="item" key={s.id}>
                        <button className="main" onClick={() => open(s.id)}>
                          <SquareTerminal />
                          <div className="grow">
                            <strong>{s.host.name}</strong>
                            <small>
                              {s.name ? 'tmux · ' + s.name : 'SSH ' + (i + 1)}　
                              {s.state}
                            </small>
                          </div>
                        </button>
                        <button
                          aria-label="关闭会话"
                          onClick={() => {
                            open(s.id);
                            show('断开会话');
                          }}
                        >
                          <X />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
            {page === '片段' && (
              <>
                <p>常用命令保存在本机，在终端内点片段图标即可插入。</p>
                <div className="card">
                  {snippets.map((s, i) => (
                    <button key={i} className="line" onClick={() => snippet(i)}>
                      <Command />
                      <span className="grow">
                        {s.name}
                        <small>{s.command}</small>
                      </span>
                      <Pencil size={16} />
                    </button>
                  ))}
                </div>
                {!snippets.length && (
                  <button className="primary" onClick={() => snippet(0)}>
                    新增片段
                  </button>
                )}
              </>
            )}
            {page === '密钥' && (
              <>
                <p>
                  从文件导入或从坚果云同步，然后在主机设置中选择私钥。此处仅显示指纹。
                </p>
                {vault.keys.map((k, i) => (
                  <div key={k.id} className="note">
                    <KeyRound />
                    <div className="grow">
                      {k.name}
                      <small style={{ whiteSpace: 'normal' }}>
                        {k.fingerprint}
                      </small>
                    </div>
                    <button
                      aria-label="移除密钥"
                      onClick={() => {
                        edit(i);
                        show('移除密钥');
                      }}
                    >
                      <X size={17} />
                    </button>
                  </div>
                ))}
                <button className="primary" onClick={() => show('导入私钥')}>
                  <Plus />
                  导入私钥
                </button>
                <button className="wide" onClick={() => show('坚果云同步')}>
                  <Cloud />
                  同步资料库
                </button>
              </>
            )}
          </article>
          <nav>
            {Object.entries(pages).map(([name, Icon], i) => (
              <Fragment key={name}>
                {i === 2 && (
                  <button
                    className="create"
                    aria-label="新建连接"
                    onClick={() => show('新建连接')}
                  >
                    <Plus size={23} />
                  </button>
                )}
                <button
                  key={name}
                  aria-pressed={page === name}
                  onClick={() => {
                    navigate(name as Page);
                    tell('');
                  }}
                >
                  <Icon size={21} />
                  {name === '主机' ? '工作台' : name}
                  {name === '会话' && sessions.length > 0 && <i />}
                </button>
              </Fragment>
            ))}
          </nav>
        </main>
      )}
      {sessions.map((s, i) => (
        <Console
          blocked={!!sheet}
          position={i + 1}
          key={s.id}
          s={s}
          visible={s.id === active}
          count={sessions.length}
          switcher={() => show('切换会话')}
          adjacent={adjacent}
          update={(state) =>
            set((prev) =>
              prev.map((t) => (t.id === s.id ? { ...t, state } : t)),
            )
          }
          back={back}
          files={() => show('SFTP')}
          snippets={() => show('插入片段')}
          close={() => show('断开会话')}
          retry={() => connect(s.host, s.name, s.id)}
        />
      ))}
      {sheet && (
        <div
          className="shade"
          onClick={(e) => {
            if (e.target === e.currentTarget) back();
          }}
        >
          <aside key={sheet} aria-modal="true" role="dialog" aria-label={sheet}>
            <div className="bar">
              <h2>{sheet}</h2>
              <button disabled={locked} onClick={back} aria-label="取消">
                <X />
              </button>
            </div>
            {sheet === '新建连接' && (
              <>
                <button className="line" onClick={() => addHost()}>
                  <Plus />
                  新建 SSH 主机
                </button>
                <button
                  className="line"
                  onClick={() => {
                    show('坚果云同步');
                  }}
                >
                  <Cloud />
                  从坚果云同步
                </button>
                {vault.hosts.length > 0 && (
                  <>
                    <h3>连接已保存主机</h3>
                    {vault.hosts.map((h) => (
                      <button
                        key={h.id}
                        className="line"
                        onClick={() => {
                          select(h);
                          show('主机操作');
                        }}
                      >
                        <Server size={18} />
                        <div className="grow">
                          {h.name}
                          <small>{endpointLabel(h)}</small>
                        </div>
                        <ChevronRight size={16} />
                      </button>
                    ))}
                  </>
                )}
              </>
            )}
            {sheet === '主机操作' && host && (
              <>
                <div className="note">
                  <Server />
                  <div className="grow">
                    <strong>{host.name}</strong>
                    <small>{endpointLabel(host)}</small>
                  </div>
                </div>
                <button className="line" onClick={() => connect(host)}>
                  <Terminal />
                  连接 SSH
                </button>
                <button className="line" onClick={() => show('命名会话')}>
                  <Radio />
                  <div>
                    持久会话<small>用 tmux 新建或接回远程任务</small>
                  </div>
                </button>
                <button className="line" onClick={() => show('编辑主机')}>
                  <Pencil size={19} />
                  编辑主机
                </button>
              </>
            )}
            {sheet === '切换会话' && current && (
              <>
                {sessions.map((s, i) => (
                  <button
                    key={s.id}
                    className="line"
                    aria-current={s.id === current.id ? 'true' : undefined}
                    onClick={() => switchTo(s.id)}
                  >
                    <span className="light" data-state={s.state} />
                    <div className="grow">
                      <strong>{s.host.name}</strong>
                      <small>
                        {s.name ? 'tmux · ' + s.name : 'SSH ' + (i + 1)} ·{' '}
                        {s.state}
                      </small>
                    </div>
                    {s.id === current.id && <Check size={18} />}
                  </button>
                ))}
                <button
                  className="primary"
                  onClick={() => {
                    open(undefined);
                    navigate('主机');
                    search('');
                    chooseGroup('');
                    show(undefined);
                  }}
                >
                  <Plus size={18} />
                  连接其他主机
                </button>
                <button className="wide" onClick={() => show('断开会话')}>
                  断开当前会话
                </button>
              </>
            )}
            {(sheet === '新增主机' || sheet === '编辑主机') && (
              <HostForm
                seed={host ? undefined : preset}
                host={host}
                vault={vault}
                done={done}
              />
            )}
            {sheet === '坚果云同步' && (
              <Sync vault={vault} done={done} lock={lock} />
            )}
            {(sheet === '导入私钥' || sheet === '移除密钥') && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const form = new FormData(e.currentTarget);
                  lock(true);
                  try {
                    const state =
                      sheet === '导入私钥'
                        ? await request<Vault | false>('importKey', {
                            name: String(form.get('name')),
                          })
                        : await request('removeKey', {
                            value: { id: vault.keys[index].id },
                          });
                    if (state) done(state);
                  } catch (e) {
                    tell((e as Error).message);
                    show(undefined);
                  } finally {
                    lock(false);
                  }
                }}
              >
                {sheet === '导入私钥' ? (
                  <>
                    <label>
                      密钥名称
                      <input
                        name="name"
                        required
                        maxLength={120}
                        placeholder="例如 Studio Ed25519"
                      />
                    </label>
                    <p>
                      从文件选择器导入 OpenSSH 或 PEM
                      私钥。密钥副本会保存在本机加密资料库中，确认同步时也会加密上传。
                    </p>
                  </>
                ) : (
                  <p>
                    确认移除「{vault.keys[index].name}
                    」？下次同步可将此变更同步到其他设备。
                  </p>
                )}
                <button
                  className={
                    sheet === '导入私钥' ? 'primary' : 'primary danger'
                  }
                  disabled={locked}
                >
                  {sheet === '导入私钥' ? '选择文件' : '确认移除'}
                </button>
              </form>
            )}
            {sheet === '命名会话' && host && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  connect(
                    host,
                    String(new FormData(e.currentTarget).get('name')),
                  );
                }}
              >
                <label>
                  {host.name} · tmux
                  <input
                    name="name"
                    defaultValue="rovide"
                    autoCapitalize="none"
                    required
                    pattern="[a-zA-Z0-9_][a-zA-Z0-9_\-]{0,47}"
                    maxLength={48}
                  />
                </label>
                <p>
                  使用与电脑相同的会话名即可接回。首次连接会新建会话，需要服务器安装
                  tmux。
                </p>
                <button className="primary">连接会话</button>
              </form>
            )}
            {sheet === '断开会话' && current && (
              <>
                <p>
                  {current.name
                    ? '仅断开此设备，服务器上的 tmux 会话将继续运行。'
                    : '关闭此终端后，普通 SSH 中的前台任务可能结束。'}
                </p>
                <button
                  className="primary danger"
                  onClick={() => {
                    set((prev) => prev.filter((s) => s.id !== current.id));
                    open(undefined);
                    show(undefined);
                    navigate('会话');
                  }}
                >
                  关闭终端
                </button>
              </>
            )}
            {sheet === 'SFTP' && current && <Files session={current.id} />}
            {(sheet === '编辑片段' || sheet === '新增片段') && (
              <SnippetForm index={index} vault={vault} done={done} />
            )}
            {sheet === '插入片段' && (
              <>
                {!snippets.length && (
                  <p>还没有片段。返回主界面，在「片段」中添加常用命令。</p>
                )}
                {snippets.map((s, i) => (
                  <button
                    key={i}
                    className="line"
                    onClick={() => insert(s.command)}
                  >
                    <span className="grow">
                      {s.name}
                      <small>{s.command}</small>
                    </span>
                  </button>
                ))}
              </>
            )}
          </aside>
        </div>
      )}
    </>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
