import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Cloud,
  CodeXml,
  Command,
  CopyPlus,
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
import './style.css';

const pages = { 主机: Server, 会话: Layers, 片段: ScrollText, 密钥: KeyRound };
type Page = keyof typeof pages;
type Sheet =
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
  const groups = new Map<string, Host[]>();
  for (const h of vault.hosts) {
    if (
      ![h.name, h.target, h.username, h.group, ...(h.tags ?? [])]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase())
    )
      continue;
    const group = h.group || '未分组';
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group)!.push(h);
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
      navigate('会话');
    } else if (page !== '主机') navigate('主机');
    else if (query) search('');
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
    if (sheet === '坚果云同步') tell('同步完成');
  }
  const addHost = () => {
    select(undefined);
    show('新增主机');
  };
  function snippet(i: number) {
    edit(i);
    show(i === snippets.length ? '新增片段' : '编辑片段');
  }
  function insert(command: string) {
    if (!current) return;
    show(undefined);
    const term = terminals.get(current.id);
    term?.paste(command);
    term?.focus();
  }
  return (
    <>
      {!current && (
        <main>
          <header>
            <div className="brand">
              <CodeXml size={21} />
            </div>
            <b>Rovide</b>
            <button className="cloud" onClick={() => show('坚果云同步')}>
              <Cloud size={19} />
              坚果云
            </button>
            {page === '主机' && (
              <button className="add" aria-label="新增主机" onClick={addHost}>
                <Plus />
              </button>
            )}
            {page === '片段' && (
              <button
                className="add"
                aria-label="新增片段"
                onClick={() => snippet(snippets.length)}
              >
                <Plus />
              </button>
            )}
          </header>
          <article>
            <div className="title">
              <h1>{page}</h1>
              <span>
                {
                  {
                    主机: vault.hosts.length,
                    会话: sessions.length,
                    片段: snippets.length,
                    密钥: vault.keys.length,
                  }[page]
                }
              </span>
            </div>
            {message && (
              <button className="note wide" onClick={() => tell('')}>
                {message}
                <X size={16} />
              </button>
            )}
            {page === '主机' && (
              <>
                <div className="search">
                  <Search size={18} />
                  <input
                    type="search"
                    placeholder="搜索主机、地址或标签"
                    value={query}
                    onChange={(e) => search(e.target.value)}
                  />
                </div>
                {!vault.hosts.length ? (
                  <div className="empty">
                    <div className="mark">
                      <SquareTerminal />
                    </div>
                    <h2>连接你的第一台主机</h2>
                    <p>
                      添加 SSH 服务器，或从坚果云取回
                      <br />
                      电脑上已有的主机和密钥。
                    </p>
                    <button className="primary" onClick={addHost}>
                      <Plus />
                      新增主机
                    </button>
                    <button className="wide" onClick={() => show('坚果云同步')}>
                      <Cloud />
                      从坚果云同步
                    </button>
                  </div>
                ) : !groups.size ? (
                  <p>没有匹配的主机</p>
                ) : (
                  <>
                    {[...groups].map(([group, hosts]) => (
                      <section key={group}>
                        <h3>
                          {group}　{hosts.length}
                        </h3>
                        <div className="card">
                          {hosts.map((h) => (
                            <div key={h.id} className="item">
                              <button
                                className="main"
                                onClick={() => connect(h)}
                              >
                                <span className="badge">
                                  <Server size={19} />
                                  {sessions.some(
                                    (s) =>
                                      sameHost(s.host, h) && s.state === '在线',
                                  ) && <i />}
                                </span>
                                <div className="grow">
                                  <strong>{h.name}</strong>
                                  <small>
                                    {h.username && h.username + '@'}
                                    {h.target}
                                    {h.port !== 22 && ':' + h.port}
                                  </small>
                                </div>
                              </button>
                              <button
                                aria-label="命名会话"
                                onClick={() => {
                                  select(h);
                                  show('命名会话');
                                }}
                              >
                                <CopyPlus size={19} />
                              </button>
                              <button
                                aria-label="编辑主机"
                                onClick={() => {
                                  select(h);
                                  show('编辑主机');
                                }}
                              >
                                <Pencil size={17} />
                              </button>
                            </div>
                          ))}
                        </div>
                      </section>
                    ))}
                    <p className="hint">
                      点主机直接连接 · 点 <CopyPlus size={15} /> 新建或接回 tmux
                      会话
                    </p>
                  </>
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
                    {sessions.map((s) => (
                      <div className="item" key={s.id}>
                        <button className="main" onClick={() => open(s.id)}>
                          <SquareTerminal />
                          <div className="grow">
                            <strong>{s.host.name}</strong>
                            <small>
                              {s.name ? 'tmux · ' + s.name : 'SSH'}　{s.state}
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
            {Object.entries(pages).map(([name, Icon]) => (
              <button
                key={name}
                aria-pressed={page === name}
                onClick={() => {
                  navigate(name as Page);
                  tell('');
                }}
              >
                <Icon size={21} />
                {name}
                {name === '会话' && sessions.length > 0 && <i />}
              </button>
            ))}
          </nav>
        </main>
      )}
      {sessions.map((s) => (
        <Console
          key={s.id}
          s={s}
          visible={s.id === active}
          count={sessions.length}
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
          <aside role="dialog" aria-label={sheet}>
            <div className="bar">
              <h2>{sheet}</h2>
              <button disabled={locked} onClick={back} aria-label="取消">
                <X />
              </button>
            </div>
            {(sheet === '新增主机' || sheet === '编辑主机') && (
              <HostForm host={host} vault={vault} done={done} />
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
