import { createRoot } from 'react-dom/client';
import {
  useState as state,
  useEffect,
  useRef,
  useLayoutEffect,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import {
  Terminal,
  Cloud,
  PanelLeftClose,
  PanelLeftOpen,
  Server,
  Search,
  Plus,
  Minus,
  Square,
  X,
  Laptop,
  Settings2,
  Ellipsis,
  ArrowLeft,
  KeyRound,
  Check,
  Copy,
  ChevronRight,
  SlidersHorizontal,
  FileUp,
  RefreshCw,
  Trash2,
  ArrowUp,
  ArrowDown,
  History,
  Keyboard,
} from 'lucide-react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { backend, desktop, call, type PublicKey } from '../src/lib/backend';
import { workspace } from '../src/lib/routes';
import { version as appVersion } from '../package.json';
import { request, send, listeners } from '../mobile/bridge';
import { CTRL, ALT, SHIFT, encodeKey } from '../mobile/keymap';
import {
  hosts,
  keys,
  Session,
  tasks,
  subscribe,
  version,
  inventory,
  notice,
  warn,
  message,
  update,
  prefs,
  save,
  phone,
  routes,
  type Machine,
} from './core';
import { useRelease } from './useRelease';
import '@xterm/xterm/css/xterm.css';
import './minimal.css';
const dots = (c = 'green') => <b className={'dot ' + c} />,
  gap = <em />,
  empty: Machine = {
    id: '',
    name: '',
    target: '',
    port: 22,
    username: '',
    identityFile: null,
    group: '',
    source: 'app',
  };
const ref = (h: Machine) => (phone ? h.keyRef || '' : h.identityFile || '');
const bind = (h: Machine, k: string) => ({
  ...h,
  ...(phone ? { keyRef: k } : { identityFile: k || null }),
});
function dirty() {
  localStorage.setItem('minimal.dirty', '1');
  update();
}
function Icon({
  title,
  run,
  children,
}: {
  title: string;
  run: () => void;
  children: ReactNode;
}) {
  return (
    <button title={title} aria-label={title} className="icon" onClick={run}>
      {children}
    </button>
  );
}
function WindowBar() {
  if (!desktop) return gap;
  const w = getCurrentWindow();
  return (
    <>
      <em
        data-tauri-drag-region="true"
        onDoubleClick={() => w.toggleMaximize()}
      />
      <Icon title="最小化" run={() => w.minimize()}>
        <Minus />
      </Icon>
      <Icon title="最大化" run={() => w.toggleMaximize()}>
        <Square size={14} />
      </Icon>
      <Icon title="关闭" run={() => w.close()}>
        <X />
      </Icon>
    </>
  );
}
const nav = (
  icon: ReactNode,
  name: string,
  run: () => void,
  on = false,
  end?: ReactNode,
) => (
  <button className={'nav row ' + (on ? 'on' : '')} onClick={run}>
    {icon}
    {name}
    {gap}
    {end}
  </button>
);
function Surface({ t }: { t: Session }) {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = root.current!;
    el.append(t.box);
    let timer = 0;
    function size() {
      if (el.clientWidth > 60 && el.clientHeight > 50) {
        t.fit.fit();
        t.term.refresh(0, t.term.rows - 1);
      }
    }
    const obs = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = window.setTimeout(size, 100);
    });
    obs.observe(el);
    size();
    if (!phone) t.term.focus();
    return () => {
      clearTimeout(timer);
      obs.disconnect();
      t.box.remove();
    };
  }, [t]);
  return <div className="surface" ref={root} />;
}
function ToolKeys({ t }: { t: Session }) {
  const [more, set] = state(false);
  function press(k: string) {
    const m = t.inputMode;
    t.inputMode = 0;
    if (k === 'Tab' && t.suggestions.length) t.complete(t.suggestions[t.index]);
    else if (k === '粘贴')
      request<string>('paste', { session: t.link?.id })
        .then((x) => t.term.paste(x))
        .catch(warn);
    else if (k === '复制' && t.term.hasSelection())
      send('copy', { session: t.link?.id, text: t.term.getSelection() });
    else if (k !== '复制')
      t.input(
        encodeKey(
          k === 'Ctrl C' ? 'c' : k,
          m | (k === 'Ctrl C' ? CTRL : 0),
          t.term.modes.applicationCursorKeysMode,
        ),
      );
    update();
    t.term.focus();
  }
  return (
    <div className="tools" onMouseDown={(e) => e.preventDefault()}>
      {more && (
        <div className="row">
          {'Ctrl_C 复制 粘贴 Home End PgUp PgDn Ins Del Backspace F1 F2 F3 F4 F5 F6 F7 F8 F9 F10 F11 F12'
            .split(' ')
            .map((k) => (
              <button key={k} onClick={() => press(k.replace('_', ' '))}>
                {k.replace('_', ' ')}
              </button>
            ))}
        </div>
      )}
      <div className="row">
        {['Ctrl', 'Alt', 'Tab', 'Esc', '←', '↑', '↓', '→', 'Shift'].map((k) => {
          const m =
            k === 'Ctrl' ? CTRL : k === 'Alt' ? ALT : k === 'Shift' ? SHIFT : 0;
          return (
            <button
              key={k}
              className={m & t.inputMode ? 'on' : ''}
              onClick={() => {
                if (m) {
                  t.inputMode ^= m;
                  update();
                  t.term.focus();
                } else press(k);
              }}
            >
              {k}
            </button>
          );
        })}
        <button onClick={() => set(!more)}>
          <Keyboard />
        </button>
      </div>
    </div>
  );
}
type Source = { path?: string; text?: string; file?: string };
function Pair({ done }: { done: (k: PublicKey) => void }) {
  const [priv, A] = state<Source>({}),
    [pub, B] = state<Source>({}),
    [name, N] = state(''),
    [busy, W] = state(false),
    [error, E] = state('');
  const zone = useRef<HTMLDivElement>(null);
  function files(list: Source[]) {
    if (list.length > 2) return E('请选择一对密钥');
    const isPub = (s: Source) =>
      s.path ? /\.pub$/i.test(s.path) : !s.text?.includes('PRIVATE KEY-----');
    if (list.length === 2 && isPub(list[0]) === isPub(list[1]))
      return E('请分别选择公钥和私钥');
    for (const s of list) {
      (isPub(s) ? B : A)(s);
      if (s.path && !isPub(s)) N((v) => v || s.path!.split(/[\\/]/).pop()!);
    }
    E('');
  }
  useEffect(() => {
    if (phone) {
      listeners.set('dropKeys', (type, v) =>
        type === 'error'
          ? E(v)
          : files(
              JSON.parse(v).map((text: string) => ({
                text,
                file: '已拖入文件',
              })),
            ),
      );
      send('acceptKeys', { enabled: true });
      return () => {
        listeners.delete('dropKeys');
        send('acceptKeys', { enabled: false });
      };
    }
    if (!desktop) return;
    const stop = getCurrentWebview().onDragDropEvent(({ payload: e }) => {
      if (e.type !== 'drop' || !zone.current) return;
      const el = document.elementFromPoint(
        e.position.x / devicePixelRatio,
        e.position.y / devicePixelRatio,
      );
      if (!zone.current.contains(el)) return;
      if (e.paths.length === 1 && el?.closest('.pubField'))
        B({ path: e.paths[0] });
      else files(e.paths.map((path) => ({ path })));
    });
    return () => {
      void stop.then((f) => f()).catch(warn);
    };
  }, []);
  function area(title: string, v: Source, set: (s: Source) => void) {
    return (
      <div className={v === pub ? 'pubField' : ''}>
        <div className="row">
          {title}
          {gap}
          <button
            onClick={async () => {
              try {
                if (phone) {
                  const text = await request<string>('keyDocument');
                  if (text) files([{ text, file: '已选择文件' }]);
                } else {
                  const path = await backend.pickTransferPath(false);
                  if (path) {
                    set({ path });
                    if (v === priv && !name) N(path.split(/[\\/]/).pop() || '');
                  }
                }
              } catch (e) {
                warn(e);
              }
            }}
          >
            <FileUp />
            选择文件
          </button>
        </div>
        {v.path || v.text ? (
          <div className="row input">
            <Check />
            {v.path?.split(/[\\/]/).pop() || v.file || '已粘贴'}
            {gap}
            <Icon title="移除" run={() => set({})}>
              <X />
            </Icon>
          </div>
        ) : (
          <textarea
            autoCapitalize="off"
            spellCheck={false}
            placeholder="拖入文件或粘贴"
            onDrop={async (e) => {
              if (e.dataTransfer.files.length) {
                e.preventDefault();
                const list = [...e.dataTransfer.files];
                if (list.some((f) => f.size > 1048576)) return E('最大 1 MiB');
                files(
                  await Promise.all(
                    list.map(async (f) => ({
                      text: await f.text(),
                      file: f.name,
                    })),
                  ),
                );
              }
            }}
            onPaste={(e) => {
              e.preventDefault();
              const text = e.clipboardData.getData('text').trim();
              if (text) files([{ text }]);
            }}
            onChange={(e) => {
              if (e.target.value.trim()) set({ text: e.target.value });
            }}
          />
        )}
      </div>
    );
  }
  async function submit() {
    W(true);
    E('');
    try {
      const label = name.trim();
      let key: PublicKey | undefined;
      if (phone) {
        const old = new Set(keys.map((k) => k.id));
        await request('importText', {
          name: label,
          text: priv.text?.trim().replace(/\r\n/g, '\n') + '\n',
          publicText: pub.text || '',
        });
        await inventory();
        key = keys.find((k) => !old.has(k.id));
      } else {
        key = await call<PublicKey>('import_key_pair', {
          label,
          privateText: priv.text || null,
          privatePath: priv.path || null,
          publicText: pub.text || null,
          publicPath: pub.path || null,
        });
        await inventory();
      }
      if (!key) throw Error('请检查密钥库');
      dirty();
      done(key);
    } catch (e) {
      E(message(e));
    } finally {
      W(false);
    }
  }
  return (
    <div ref={zone} className="stack">
      <label>
        名称
        <input value={name} onChange={(e) => N(e.target.value)} />
      </label>
      {area('私钥', priv, A)}
      {area('公钥 · 可自动提取', pub, B)}
      {error && <small role="alert">{error}</small>}
      <div className="row">
        {gap}
        <button
          className="go"
          disabled={!name.trim() || !(priv.text || priv.path) || busy}
          onClick={submit}
        >
          {busy ? '校验中…' : '校验并保存'}
        </button>
      </div>
    </div>
  );
}
type Change = {
  id: string;
  name: string;
  action: string;
  conflict?: boolean;
  local?: { detail: string } | null;
  cloud?: { detail: string } | null;
};
function Sync() {
  const [account, A] = state(''),
    [pass, P] = state(''),
    [creating, create] = state(false),
    [repeat, repeatPhrase] = state(''),
    [phrase, S] = state(''),
    [plan, L] = state<Change[]>(),
    [choices, C] = state<Record<string, 'local' | 'cloud'>>({}),
    [info, I] = state(''),
    [busy, B] = state(false),
    [confirm, F] = state(false),
    [done, D] = state(false),
    [endpoint, U] = state('https://dav.jianguoyun.com/dav/'),
    [saved, H] = state(false);
  const id = useRef(''),
    alive = useRef(true);
  async function cancel() {
    if (!id.current) return;
    const token = id.current;
    id.current = '';
    await (phone ? request('cancel') : backend.cancelWebdavSync(token)).catch(
      warn,
    );
  }
  useEffect(() => {
    alive.current = true;
    if (phone)
      request('overview')
        .then((v) => A(v.account || ''))
        .catch(warn);
    else
      backend
        .webdavSettings()
        .then((v) => {
          A(v.username);
          H(v.hasPassword);
          if (v.endpoint) U(v.endpoint);
        })
        .catch(warn);
    return () => {
      alive.current = false;
      void cancel();
    };
  }, []);
  const unresolved = plan?.some(
    (c) => (c.conflict || c.action === '冲突') && !choices[c.id],
  );
  async function run() {
    B(true);
    I('');
    try {
      if (plan) {
        if (creating && repeat !== phrase) {
          I('两次口令不一致');
          return;
        }
        if (!confirm && plan.length) {
          F(true);
          return;
        }
        if (phone) await request('commit', { choices });
        else
          await backend.commitWebdavSync(
            id.current,
            Object.entries(choices).map(([id, choice]) => ({ id, choice })),
          );
        id.current = '';
        L(undefined);
        C({});
        F(false);
        await inventory();
        localStorage.removeItem('minimal.dirty');
        localStorage.setItem('minimal.synced', new Date().toISOString());
        S('');
        repeatPhrase('');
        create(false);
        D(true);
        update();
      } else {
        let rows: Change[];
        if (phone) {
          const result = await request<{
            changes: Change[];
            cloudExists: boolean;
          }>('previewDetails', {
            account,
            appPassword: pass,
            phrase,
          });
          rows = result.changes;
          create(!result.cloudExists);
          id.current = 'mobile';
        } else {
          await backend.saveWebdavSettings(endpoint, account, pass);
          H(true);
          await backend.enableWebdavSync(true);
          const v = await backend.previewWebdavSync(
            phrase,
            crypto.randomUUID(),
          );
          id.current = v.id;
          rows = v.changes;
          create(!v.cloudExists);
          I(v.warnings.filter((s) => !s.startsWith('同步内容包含')).join(' '));
        }
        if (!alive.current) {
          await cancel();
          return;
        }
        P('');
        L(rows);
      }
    } catch (e) {
      I(message(e));
      await cancel();
      L(undefined);
      F(false);
      C({});
    } finally {
      B(false);
    }
  }
  return (
    <div className="stack">
      <h2>{plan ? (confirm ? '确认同步' : '同步预览') : '坚果云'}</h2>
      {done ? (
        <>
          <div className="row">
            {dots()}已同步{gap}
            <button onClick={() => D(false)}>
              <RefreshCw />
              再次检查
            </button>
          </div>
          <div className="line">
            <Server />
            主机{gap}
            {hosts.filter((h) => h.source === 'app').length} 台
          </div>
          <div className="line">
            <KeyRound />
            托管密钥{gap}
            {keys.filter((k) => phone || k.source === 'managed').length} 把
          </div>
        </>
      ) : (
        <>
          {plan ? (
            <>
              {creating && !confirm && (
                <label>
                  创建资料库 · 再次输入加密口令
                  <input
                    type="password"
                    placeholder="口令无法找回"
                    value={repeat}
                    onChange={(e) => repeatPhrase(e.target.value)}
                  />
                </label>
              )}
              {plan.length > 0 && (
                <div className="appNote">
                  <KeyRound />
                  包含托管私钥和已保存凭据 · 加密传输
                </div>
              )}
              {!plan.length && (
                <small>{creating ? '新资料库' : '两端内容一致'}</small>
              )}
              {plan.map((c) => {
                const conflict = c.conflict || c.action === '冲突';
                const action =
                  (
                    {
                      upload: '上传',
                      download: '下载',
                      delete: c.local ? '删除本机' : '删除云端',
                      conflict: '冲突',
                    } as Record<string, string>
                  )[c.action] || c.action;
                return (
                  <div className="line" key={c.id}>
                    {conflict ? (
                      dots('yellow')
                    ) : action.startsWith('删除') ? (
                      <Trash2 color="#bd4040" />
                    ) : action === '上传' ? (
                      <ArrowUp color="#417be1" />
                    ) : (
                      <ArrowDown color="#417be1" />
                    )}
                    <div>
                      {c.name}
                      <small>
                        {c.id.startsWith('key:')
                          ? '托管密钥'
                          : c.id.startsWith('host:')
                            ? '主机'
                            : '身份'}
                      </small>
                      {conflict && (
                        <>
                          <small>
                            本机　
                            {c.local?.detail ??
                              (c.local === null ? '已删除' : '本机版本')}
                          </small>
                          <small>
                            云端　
                            {c.cloud?.detail ??
                              (c.cloud === null ? '已删除' : '云端版本')}
                          </small>
                        </>
                      )}
                    </div>
                    {gap}
                    {conflict ? (
                      <select
                        disabled={confirm}
                        value={choices[c.id] || ''}
                        onChange={(e) =>
                          C({
                            ...choices,
                            [c.id]: e.target.value as 'local' | 'cloud',
                          })
                        }
                      >
                        <option value="">选择版本</option>
                        <option value="local">保留本机</option>
                        <option value="cloud">保留云端</option>
                      </select>
                    ) : (
                      action
                    )}
                  </div>
                );
              })}
            </>
          ) : (
            <>
              <label>
                坚果云账号
                <input
                  value={account}
                  onChange={(e) => {
                    A(e.target.value);
                    H(false);
                  }}
                />
              </label>
              <label>
                第三方应用密码
                <input
                  type="password"
                  placeholder={saved ? '已保存' : ''}
                  value={pass}
                  onChange={(e) => P(e.target.value)}
                />
              </label>
              <label>
                资料库加密口令
                <input
                  type="password"
                  placeholder="至少 12 位"
                  value={phrase}
                  onChange={(e) => S(e.target.value)}
                />
              </label>
              {!phone && (
                <details>
                  <summary>WebDAV</summary>
                  <input
                    value={endpoint}
                    onChange={(e) => {
                      U(e.target.value);
                      H(false);
                    }}
                  />
                </details>
              )}
            </>
          )}
          {info && <small role="alert">{info}</small>}
          <div className="row">
            {plan && (
              <button
                disabled={busy}
                onClick={() => {
                  if (confirm) return F(false);
                  void cancel();
                  L(undefined);
                  C({});
                  I('');
                }}
              >
                {confirm ? '返回' : '取消'}
              </button>
            )}
            {gap}
            <button
              disabled={
                busy ||
                !!unresolved ||
                (creating && !!plan && !repeat) ||
                (!plan &&
                  (!account || (!saved && !pass) || [...phrase].length < 12))
              }
              className="go"
              onClick={run}
            >
              {busy
                ? '处理中…'
                : plan
                  ? confirm
                    ? '确认同步 ' + plan.length + ' 项'
                    : plan.length
                      ? '核对变更'
                      : '完成'
                  : '解锁并预览'}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
function App() {
  useSyncExternalStore(subscribe, version);
  const [page, G] = state(''),
    [draft, H] = state<Machine>(),
    [pw, P] = state(''),
    [active, T] = state(''),
    [q, Q] = state(''),
    [compact, Z] = state(false),
    [sheet, M] = state(false),
    [menu, O] = state(''),
    [key, K] = state<PublicKey>(),
    [name, N] = state(''),
    [busy, B] = state(false),
    [ask, F] = state(''),
    [newTab, V] = state(false);
  const release = useRelease();
  const t = newTab ? undefined : tasks.find((x) => x.id === active),
    search = useRef<HTMLInputElement>(null);
  const go = (v = '') => {
    G(v);
    F('');
    O('');
    M(false);
    Z(false);
  };
  function edit(h?: Machine) {
    P('');
    H(h);
    Q('');
    O('');
    Z(false);
    F('');
  }
  function pick(x: Session) {
    V(false);
    T(x.id);
    go();
    edit();
  }
  function launch(h?: Machine, idx = 0) {
    if (phone && !h) return;
    const s = new Session(
      h
        ? {
            host: h,
            name: h.name,
            route: routes(h)[idx],
            mode: 'ssh',
            dir: workspace(h).directory,
          }
        : { name: '本地', mode: 'local', dir: prefs.home },
    );
    tasks.push(s);
    pick(s);
    update();
    requestAnimationFrame(() => {
      if (tasks.includes(s)) void s.connect();
    });
  }
  function close(s: Session) {
    s.detach();
    s.term.dispose();
    tasks.splice(tasks.indexOf(s), 1);
    if (t === s) T(tasks.at(-1)?.id || '');
    update();
  }
  function back() {
    if (sheet) M(false);
    else if (menu) O('');
    else if (['import', 'generate', 'key'].includes(page))
      go(draft ? '' : 'keys');
    else if (page) go();
    else if (draft) edit();
    else if (q) Q('');
    else if (phone && t) V(true);
    else return false;
    return true;
  }
  useEffect(() => {
    void inventory().catch(warn);
  }, []);
  useEffect(() => {
    window.rovideBack = back;
    function hot(e: KeyboardEvent) {
      if (e.key === 'Escape' && back()) e.preventDefault();
      else if (
        e.ctrlKey &&
        (e.shiftKey || !t) &&
        ['KeyK', 'KeyB', 'KeyT'].includes(e.code)
      ) {
        e.preventDefault();
        if (e.code === 'KeyK') {
          go();
          V(!t || phone);
          requestAnimationFrame(() => search.current?.focus());
        } else if (e.code === 'KeyB') Z(!compact);
        else {
          go();
          V(true);
        }
      } else if (e.ctrlKey && e.key === ',') {
        e.preventDefault();
        go('settings');
      }
    }
    window.addEventListener('keydown', hot, true);
    return () => window.removeEventListener('keydown', hot, true);
  });
  async function store(connect: boolean) {
    if (!draft) return;
    const value = {
      ...draft,
      name: draft.name.trim() || draft.target.trim(),
      target: draft.target.trim(),
      username: draft.username?.trim() || null,
    };
    if (
      !value.target ||
      !value.port ||
      value.port < 1 ||
      value.port > 65535 ||
      !Number.isInteger(value.port) ||
      (phone && !value.username)
    )
      return warn('请检查地址、端口和用户名');
    B(true);
    try {
      const id = phone
        ? (
            await request<{ savedId: string }>('save', {
              value: {
                ...value,
                password: pw,
                keyRef: value.keyRef || '',
                jumpHosts: value.jumpHosts || [],
              },
            })
          ).savedId
        : (await backend.saveHost(value, pw || undefined)).id;
      await inventory();
      const saved = hosts.find((h) => h.id === id);
      if (!saved || ref(saved) !== ref(value))
        throw Error('登录身份未正确保存，请重新选择');
      dirty();
      edit();
      if (connect) launch(saved);
    } catch (e) {
      warn(e);
    } finally {
      B(false);
    }
  }
  function imported(k: PublicKey) {
    if (draft) {
      H(bind(draft, k.privatePath));
      go();
    } else {
      K(k);
      go('key');
    }
  }
  const filtered = hosts.filter((h) =>
    (h.name + ' ' + h.target).toLowerCase().includes(q.toLowerCase()),
  );
  function quick() {
    if (filtered.length && !q.includes('@')) return launch(filtered[0]);
    const m = q
      .trim()
      .match(/^(?:ssh\s+)?(?:([^@\s]+)@)?([^:\s]+)(?:(?::|\s+-p\s+)(\d+))?$/);
    if (m)
      edit({
        ...empty,
        name: m[2],
        username: m[1] || '',
        target: m[2],
        port: Number(m[3] || 22),
      });
  }
  const searchBox = (
    <div className="search row">
      <Search />
      <input
        ref={search}
        placeholder="搜索主机"
        value={q}
        onChange={(e) => Q(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') quick();
        }}
      />
      {q ? (
        <Icon title="清空" run={() => Q('')}>
          <X />
        </Icon>
      ) : (
        !phone && <small>Ctrl ⇧ K</small>
      )}
    </div>
  );
  const form = draft && (
    <div className="edit">
      <label>
        名称
        <input
          autoFocus={!phone}
          value={draft.name}
          placeholder={draft.target}
          onChange={(e) => H({ ...draft, name: e.target.value })}
        />
      </label>
      <div className="row">
        <label>
          主机
          <input
            value={draft.target}
            onChange={(e) => H({ ...draft, target: e.target.value })}
          />
        </label>
        <label className="port">
          端口
          <input
            inputMode="numeric"
            value={draft.port ?? ''}
            onChange={(e) =>
              H({
                ...draft,
                port: e.target.value ? Number(e.target.value) : null,
              })
            }
          />
        </label>
      </div>
      <label>
        用户名
        <input
          autoCapitalize="none"
          value={draft.username || ''}
          onChange={(e) => H({ ...draft, username: e.target.value })}
        />
      </label>
      <label>
        登录密钥
        <select
          value={ref(draft)}
          onChange={(e) =>
            e.target.value === '+'
              ? go('import')
              : H(bind(draft, e.target.value))
          }
        >
          <option value="">默认身份 / 密码</option>
          {ref(draft) && !keys.some((k) => k.privatePath === ref(draft)) && (
            <option value={ref(draft)}>已配置密钥</option>
          )}
          {keys.map((k) => (
            <option key={k.privatePath} value={k.privatePath}>
              {k.name} · {k.fingerprint.split('SHA256:').pop()?.slice(0, 6)}
            </option>
          ))}
          <option value="+">＋ 导入密钥</option>
        </select>
      </label>
      <details>
        <summary>更多选项</summary>
        <label>
          保存密码
          <input
            type="password"
            value={pw}
            onChange={(e) => P(e.target.value)}
          />
        </label>
        <label>
          工作目录
          <input
            value={workspace(draft).directory}
            onChange={(e) =>
              H({
                ...draft,
                workspace: { ...workspace(draft), directory: e.target.value },
              })
            }
          />
        </label>
        {draft.jumpHosts?.map((j, index) => (
          <div className="row" key={j}>
            {hosts.find((h) => h.id === j)?.name || j}
            {gap}
            <Icon
              title="移除跳板"
              run={() =>
                H({
                  ...draft,
                  jumpHosts: draft.jumpHosts?.filter((_, n) => n !== index),
                })
              }
            >
              <X />
            </Icon>
          </div>
        ))}
        <select
          value=""
          onChange={(e) =>
            H({
              ...draft,
              jumpHosts: [...(draft.jumpHosts || []), e.target.value],
            })
          }
        >
          <option value="">添加跳板</option>
          {hosts
            .filter(
              (h) => h.id !== draft.id && !draft.jumpHosts?.includes(h.id),
            )
            .map((h) => (
              <option value={h.id} key={h.id}>
                {h.name}
              </option>
            ))}
        </select>
      </details>
      <div className="row">
        <button disabled={busy} onClick={() => store(false)}>
          保存
        </button>
        {gap}
        <button className="go" disabled={busy} onClick={() => store(true)}>
          保存并连接
        </button>
      </div>
    </div>
  );
  const list = (
    <>
      <div className="sub row">
        {phone
          ? draft
            ? draft.id
              ? '编辑主机'
              : '新建主机'
            : '主机'
          : '主机'}
        {gap}
        {!phone && (
          <Icon
            title={draft ? '取消编辑' : '新建主机'}
            run={() => edit(draft ? undefined : empty)}
          >
            {draft ? <X /> : <Plus />}
          </Icon>
        )}
      </div>
      <div className={'hostlist ' + (draft ? 'editing' : '')}>
        {filtered.map((h) => (
          <div key={h.id}>
            <div
              className={'nav row ' + (t?.spec.host?.id === h.id ? 'on' : '')}
            >
              <button
                className="host"
                title={h.target}
                onClick={() => launch(h)}
              >
                <Server />
                <span>{h.name}</span>
                {tasks.some((s) => s.spec.host?.id === h.id && s.online) &&
                  dots()}
              </button>
              <Icon
                title="主机操作"
                run={() => {
                  O(menu === h.id ? '' : h.id);
                  F('');
                }}
              >
                <Ellipsis />
              </Icon>
            </div>
            {menu === h.id && (
              <div className="menu">
                {routes(h).map((r, j) => (
                  <button key={j} onClick={() => launch(h, j)}>
                    {r.name} · {r.target}
                  </button>
                ))}
                {h.source !== 'system' && (
                  <>
                    <button onClick={() => edit(h)}>编辑主机</button>
                    <button
                      onClick={async () => {
                        if (ask !== h.id) return F(h.id);
                        try {
                          if (phone)
                            await request('remove', { value: { id: h.id } });
                          else await backend.removeHost(h.id);
                          await inventory();
                          dirty();
                          edit();
                        } catch (e) {
                          warn(e);
                        }
                      }}
                    >
                      {ask === h.id ? '确认删除' : '删除主机'}
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
      {form}
    </>
  );
  const cloudState = localStorage.getItem('minimal.dirty') ? (
    <small>{dots('yellow')}待同步</small>
  ) : localStorage.getItem('minimal.synced') ? (
    <small>{dots()}已同步</small>
  ) : null;
  const settings = ['keys', 'key', 'import', 'generate'].includes(page)
    ? 'keys'
    : page;
  const sections = (
    <>
      {nav(
        <SlidersHorizontal />,
        '常规',
        () => go('settings'),
        settings === 'settings',
      )}
      {nav(<KeyRound />, '密钥', () => go('keys'), settings === 'keys')}
      {nav(
        <Cloud />,
        '坚果云',
        () => go('cloud'),
        settings === 'cloud',
        cloudState,
      )}
    </>
  );
  const drawer = (
    <aside className={compact && !page ? 'compact' : ''}>
      <div className="brand">
        <b className="logo">
          <Terminal />
        </b>
        <strong>Rovide</strong>
        {gap}
        {!phone ? (
          <Icon title="切换侧栏" run={() => Z(!compact)}>
            {compact ? <PanelLeftOpen /> : <PanelLeftClose />}
          </Icon>
        ) : (
          <Icon
            title={draft ? '取消编辑' : '新建主机'}
            run={() => edit(draft ? undefined : empty)}
          >
            {draft ? <X /> : <Plus />}
          </Icon>
        )}
      </div>
      {page ? (
        <>
          {nav(<ArrowLeft />, '返回终端', () => go())}
          <div className="sub">设置</div>
          {sections}
        </>
      ) : compact && !phone ? (
        <>
          {nav(<Plus />, '', () => edit(empty))}
          {nav(<Server />, '', () => Z(false))}
          {gap}
          {nav(<Cloud />, '', () => go('cloud'))}
          {nav(<Settings2 />, '', () => go('settings'))}
        </>
      ) : (
        <>
          {searchBox}
          <div className="list" key={draft?.id ?? 'none'}>
            {list}
          </div>
          {!phone && nav(<Laptop />, '本地终端', () => launch())}
          {nav(<Cloud />, '坚果云', () => go('cloud'), false, cloudState)}
          {!phone &&
            nav(
              <Settings2 />,
              '设置',
              () => go('settings'),
              false,
              release.available ? dots('blue') : null,
            )}
        </>
      )}
    </aside>
  );
  const head = (text: string, tools?: ReactNode) => (
    <div className="row">
      {(phone || ['import', 'key', 'generate'].includes(page)) && (
        <Icon title="返回" run={back}>
          <ArrowLeft />
        </Icon>
      )}
      <h2>{text}</h2>
      {gap}
      {tools}
    </div>
  );
  const config = (
    <div className="page" key={page}>
      {page === 'cloud' ? (
        <>
          {phone && (
            <Icon title="返回" run={back}>
              <ArrowLeft />
            </Icon>
          )}
          <Sync />
        </>
      ) : page === 'keys' ? (
        <>
          {head(
            '密钥',
            <>
              {!phone && <button onClick={() => go('generate')}>生成</button>}
              <button className="go" onClick={() => go('import')}>
                导入
              </button>
            </>,
          )}
          {keys.map((k) => (
            <button
              key={k.privatePath}
              className="line"
              onClick={() => {
                K(k);
                go('key');
              }}
            >
              <KeyRound />
              <div>
                {k.name}
                <small>
                  {k.publicKey?.split(' ')[0]} ·{' '}
                  {hosts.filter((h) => ref(h) === k.privatePath).length} 台主机
                </small>
              </div>
              {gap}
              <small>
                {k.fingerprint.split('SHA256:').pop()?.slice(0, 10)}
              </small>
              <ChevronRight />
            </button>
          ))}
        </>
      ) : page === 'import' ? (
        <>
          {head('导入密钥')}
          <Pair done={imported} />
        </>
      ) : page === 'generate' ? (
        <>
          {head('生成密钥')}
          <label>
            名称
            <input value={name} onChange={(e) => N(e.target.value)} />
          </label>
          <button
            className="go"
            onClick={async () => {
              try {
                const k = await backend.createVaultKey(name, 'ed25519');
                await inventory();
                imported(k);
                dirty();
              } catch (e) {
                warn(e);
              }
            }}
          >
            生成 Ed25519
          </button>
        </>
      ) : page === 'key' && key ? (
        <>
          {head(key.name)}
          <div className="line">
            指纹{gap}
            <code>{key.fingerprint}</code>
          </div>
          <div className="line">
            公钥{gap}
            <button
              onClick={() =>
                navigator.clipboard
                  .writeText(key.publicKey)
                  .then(() => warn('已复制公钥'))
                  .catch(warn)
              }
            >
              <Copy />
              复制
            </button>
          </div>
          <div className="sub">关联主机</div>
          {hosts
            .filter((h) => ref(h) === key.privatePath)
            .map((h) => (
              <div className="line" key={h.id}>
                {h.name}
                {gap}
                {h.username}
              </div>
            ))}
          {key.id && (
            <button
              onClick={async () => {
                if (!ask) return F('remove');
                try {
                  if (phone)
                    await request('removeKey', { value: { id: key.id } });
                  else await backend.removeKey(key.id!);
                  await inventory();
                  dirty();
                  go('keys');
                } catch (e) {
                  warn(e);
                }
              }}
            >
              {ask ? '确认移除' : '移除密钥'}
            </button>
          )}
        </>
      ) : (
        <>
          {head('设置')}
          {phone && sections}
          <div className="line">
            终端字号{gap}
            {[-1, 1].map((m) => (
              <div className="row" key={m}>
                {m === 1 && prefs.size}
                <button
                  onClick={() => {
                    prefs.size = Math.max(10, Math.min(32, prefs.size + m));
                    save('prefs', prefs);
                    tasks.forEach(
                      (s) => (s.term.options.fontSize = prefs.size),
                    );
                    update();
                  }}
                >
                  {m === 1 ? '+' : '−'}
                </button>
              </div>
            ))}
          </div>
          <label className="line">
            命令历史{gap}
            <input
              type="checkbox"
              checked={prefs.history}
              onChange={(e) => {
                prefs.history = e.target.checked;
                save('prefs', prefs);
                update();
              }}
            />
          </label>
          {!phone && (
            <>
              <label>
                本地启动目录
                <input
                  defaultValue={prefs.home}
                  placeholder="用户主目录"
                  onChange={(e) => {
                    prefs.home = e.target.value;
                    save('prefs', prefs);
                  }}
                />
              </label>
              <label className="line">
                启动时检查更新{gap}
                <input
                  type="checkbox"
                  checked={release.enabled}
                  onChange={release.toggle}
                />
              </label>
            </>
          )}
          <div className="line">
            Rovide {appVersion}
            {gap}
            {!phone && (
              <button disabled={release.busy} onClick={() => release.run()}>
                检查更新
              </button>
            )}
          </div>
          <small>{release.msg}</small>
          {release.available && (
            <button
              className="go"
              onClick={() =>
                ask === release.available
                  ? release.run(true)
                  : F(release.available)
              }
            >
              {ask ? '确认断开会话并更新' : '安装 ' + release.available}
            </button>
          )}
        </>
      )}
    </div>
  );
  const mobileNav = (
    <footer>
      {nav(<Server />, '主机', () => {
        go();
        V(true);
      })}
      {nav(<Terminal />, '会话', () => M(!sheet))}
      {nav(<Settings2 />, '设置', () => go('settings'))}
    </footer>
  );
  const tabs = tasks.map((s) => (
    <div key={s.id} className={'row tab ' + (s === t ? 'active' : '')}>
      <button onClick={() => pick(s)}>
        <Terminal />
        {s.spec.name}
      </button>
      <Icon title="关闭标签" run={() => close(s)}>
        <X size={14} />
      </Icon>
    </div>
  ));
  return (
    <article className={phone ? 'mobile' : ''}>
      {(!phone || (!page && !t)) && drawer}
      {(!phone || page || t) && (
        <main>
          {!phone ? (
            <header>
              {!page && (
                <>
                  <div className="tabs">{tabs}</div>
                  <Icon
                    title="新标签页"
                    run={() => {
                      V(true);
                      Q('');
                    }}
                  >
                    <Plus />
                  </Icon>
                </>
              )}
              <WindowBar />
            </header>
          ) : !page && t ? (
            <header>
              <Icon title="主机" run={() => V(true)}>
                <ArrowLeft />
              </Icon>
              <button onClick={() => M(true)}>{t.spec.name}</button>
              {gap}
              {dots(t.online ? 'green' : 'yellow')}
              <Icon title="会话" run={() => M(true)}>
                <Ellipsis />
              </Icon>
            </header>
          ) : null}
          {page ? (
            config
          ) : t ? (
            <>
              <Surface key={t.id} t={t} />
              {t.suggestions.length > 0 && (
                <button
                  className="hint"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => t.complete(t.suggestions[t.index])}
                >
                  <History />
                  {t.suggestions[t.index]}
                </button>
              )}
              {phone && <ToolKeys t={t} />}
              {(!phone || t.ended || t.state === '已断开') && (
                <div className="status row">
                  {dots(t.online ? 'green' : 'yellow')}
                  {t.state}
                  <small>{t.spec.host ? 'SSH' : 'Local'}</small>
                  {!t.online && t.state !== '连接中' && (
                    <button
                      onClick={() => {
                        if (t.spec.host) {
                          const h = hosts.find((x) => x.id === t.spec.host?.id);
                          if (!h) return warn('主机已移除');
                          t.spec.host = h;
                          t.spec.route = routes(h)[0];
                        }
                        void t.connect();
                      }}
                    >
                      重新连接
                    </button>
                  )}
                  {gap}UTF-8
                </div>
              )}
            </>
          ) : (
            <div className="start">
              <div className="input row">
                <Search />
                <input
                  placeholder="主机名或 SSH 地址"
                  value={q}
                  onChange={(e) => Q(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') quick();
                  }}
                />
                <Icon title="连接" run={quick}>
                  <ChevronRight />
                </Icon>
              </div>
              <div className="row">
                <button onClick={() => edit(empty)}>
                  <Plus />
                  新建主机
                </button>
                <button onClick={() => go('cloud')}>
                  <Cloud />
                  从坚果云恢复
                </button>
              </div>
            </div>
          )}
        </main>
      )}
      {phone && !t && !page && mobileNav}
      {sheet && (
        <div className="veil" onClick={() => M(false)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            {head(
              '会话',
              <Icon
                title="连接其他主机"
                run={() => {
                  M(false);
                  V(true);
                }}
              >
                <Plus />
              </Icon>,
            )}
            {tabs}
            {mobileNav}
          </div>
        </div>
      )}
      {notice && (
        <div role="alert" className="toast">
          {notice}
        </div>
      )}
    </article>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
