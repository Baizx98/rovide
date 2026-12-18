import { createRoot } from 'react-dom/client';
import {
  useSyncExternalStore,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  Activity,
  Diamond,
  ChevronDown,
  ChevronRight,
  Plus,
  ChevronsLeft,
  ChevronsRight,
  ArrowLeft,
  MonitorDot,
  Wifi,
  Server,
  Settings,
  KeyRound,
  Cloud,
  Clock3,
  History,
  FolderOpen,
  SquareTerminal,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  X,
  Minus,
  Square,
  Search,
  Keyboard,
  Clipboard,
  Copy,
  Layers,
  RefreshCw,
} from 'lucide-react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {
  phone,
  hosts,
  prefs,
  tasks,
  recent,
  options,
  refresh,
  directory,
  distributions,
  type Route,
  type Index,
  Session,
  notice,
  history,
  subscribe,
  version,
  update,
  inventory,
  warn,
  modes,
  routes,
  type Launch,
  type Machine,
} from './core';
import { Field, Hosts, SettingsPage, same } from './Forms';
import {
  Files,
  Editor,
  Monitor,
  Mini,
  useMetrics,
  type DocumentTab,
} from './Panels';
import { request } from '../mobile/bridge';
import '@xterm/xterm/css/xterm.css';
import './theme.css';

import { encodeKey, SHIFT, ALT, CTRL } from '../mobile/keymap';
const pages = {
  字母: [
    ...'1234567890 qwertyuiop asdfghjkl zxcvbnm'.split(' ').map((x) => [...x]),
    ['Space', 'Backspace', 'Enter'],
  ],
  符号: [
    ...'~!@#$%^& *()_-+=| {}[]<>/\\ :;"\x27\x60,.?'
      .split(' ')
      .map((x) => [...x]),
    ['Space', 'Backspace', 'Enter'],
  ],
  导航: [
    ['Home', '↑', 'End', 'PgUp'],
    ['←', '↓', '→', 'PgDn'],
    ['Ins', 'Del', 'Backspace', 'Enter'],
    ['Ctrl A', 'Ctrl E', 'Ctrl K', 'Ctrl U'],
    ['Ctrl B', 'Ctrl D', 'Ctrl L', 'Ctrl Z'],
  ],
  功能: [
    ['F1', 'F2', 'F3', 'F4'],
    ['F5', 'F6', 'F7', 'F8'],
    ['F9', 'F10', 'F11', 'F12'],
    ['Shift Tab', 'Ctrl R', 'Ctrl W', 'Ctrl V'],
  ],
};
type Page = keyof typeof pages;
const quick = [
  'Esc',
  'Tab',
  'Ctrl C',
  '↑',
  '↓',
  '←',
  '→',
  'Enter',
  'Backspace',
  '/',
  '-',
  '|',
];

function Keys({ t }: { t: Session }) {
  const [page, select] = useState<Page>();
  function key(k: string) {
    const m = t.inputMode;
    t.inputMode = 0;
    if (k === 'Tab' && t.suggestions.length) t.complete(t.suggestions[t.index]);
    else if (k === 'Esc' && t.suggestions.length) t.reset();
    else
      t.input(
        encodeKey(
          k.split(' ').pop()!,
          m |
            (k.startsWith('Ctrl ') ? CTRL : k.startsWith('Shift ') ? SHIFT : 0),
          t.term.modes.applicationCursorKeysMode,
        ),
      );
    update();
  }
  const row = (list: string[], id = 0) => (
    <div key={id} className="keyrow">
      {list.map((k) => (
        <button key={k} onClick={() => key(k)}>
          {k === 'Backspace' ? '⌫' : k === 'Enter' ? '↵' : k}
        </button>
      ))}
    </div>
  );
  return (
    <div className="mobile keypad" onMouseDown={(e) => e.preventDefault()}>
      <div className="keyrow mods">
        {(['Ctrl', 'Alt', 'Shift'] as const).map((x, i) => {
          const bit = [CTRL, ALT, SHIFT][i];
          return (
            <button
              key={x}
              className={t.inputMode & bit ? 'on' : ''}
              onClick={() => {
                t.inputMode ^= bit;
                update();
              }}
            >
              {x}
            </button>
          );
        })}
        <button
          onClick={() => {
            select(undefined);
            t.term.focus();
          }}
        >
          <Keyboard />
        </button>
        <button
          onClick={() =>
            request<string>('paste', { session: t.link?.id })
              .then((s) => t.term.paste(s))
              .catch(warn)
          }
        >
          <Clipboard />
        </button>
        <button
          onClick={() => {
            const text = t.term.getSelection();
            if (text)
              void request('copy', { session: t.link?.id, text }).catch(warn);
            else warn('请先选中文本');
          }}
        >
          <Copy />
        </button>
        <button onClick={() => t.match(true)}>
          <History />
        </button>
        <button
          className={page ? 'on' : ''}
          onClick={() => {
            if (!page) t.term.blur();
            select(page ? undefined : '字母');
          }}
        >
          {page ? '收起' : '全键'}
        </button>
      </div>
      <div id="quick">{row(quick)}</div>
      {page && (
        <>
          <div className="keyrow">
            {(Object.keys(pages) as Page[]).map((x) => (
              <button
                key={x}
                className={page === x ? 'on' : ''}
                onClick={() => select(x)}
              >
                {x}
              </button>
            ))}
          </div>
          {pages[page].map(row)}
        </>
      )}
    </div>
  );
}
function Elapsed({ start }: { start: number }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((v) => v + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  const s = Math.max(0, Math.floor((Date.now() - start) / 1000));
  return (
    <code className="secondary">
      {[Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
        .map((x) => String(x).padStart(2, '0'))
        .join(':')}
    </code>
  );
}
import { address, validName, type Mux } from './tmux';
import './desk.css';
import './studio.css';
import { LocalTree, Release, useRelease } from './Studio';
type Selection = { entry: Index; row: Mux };
function App() {
  useSyncExternalStore(subscribe, version);
  const [active, activate] = useState(''),
    [panel, open] = useState(''),
    [tab, settings] = useState(''),
    [host, setHost] = useState<Machine>(),
    [side, toggle] = useState(localStorage.getItem('sidebar') !== 'rail'),
    [mon, monitor] = useState(
      localStorage.getItem('rv-monitor') === 'yes' && innerWidth > 820,
    ),
    [zen, focus] = useState(false),
    [folds, fold] = useState(['主机', '资源管理器']),
    [query, search] = useState(''),
    [doc, edit] = useState<DocumentTab>(),
    [narrow, setNarrow] = useState(innerWidth <= 625);
  const release = useRelease();
  const [closed, collapse] = useState<string[]>([]);
  const [localView, preview] = useState<{ path: string; content: string }>();
  const [fsMode, setFsMode] = useState<'local' | 'remote'>('local');
  const swipe = useRef<number>(0);
  const screen = useRef<HTMLDivElement>(null);
  const t = tasks.find((x) => x.id === active);
  const h = hosts.find((x) => x.id === t?.spec.host?.id) || t?.spec.host;

  const stats = useMetrics(t);
  const [widths, width] = useState(() => [
    Number(localStorage.getItem('rv-left')) || 246,
    Number(localStorage.getItem('rv-right')) || 290,
  ]);
  function resizeBar(i: number) {
    return (
      <div
        className="resize31"
        role="separator"
        aria-label={i ? '调整监控宽度' : '调整侧栏宽度'}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
          const next = [...widths];
          next[i] = Math.max(
            i ? 242 : 190,
            Math.min(
              i ? 440 : 380,
              i ? innerWidth - e.clientX : e.clientX - 42,
            ),
          );
          width(next);
        }}
        onPointerUp={() =>
          localStorage.setItem(i ? 'rv-right' : 'rv-left', String(widths[i]))
        }
      />
    );
  }
  const [needle, findHost] = useState(''),
    [selection, select] = useState<Selection>(),
    [anchor, place] = useState({ x: 0, y: 0 }),
    [editingDoc, showDoc] = useState(false);
  const activeRow =
    h &&
    directory
      .get(h.id)
      ?.items.find(
        (x) => t?.spec.remote === x.id && x.created === t.spec.created,
      );
  const close = () => open('');
  const pref = (page = '工作台') => {
    close();
    settings(page);
  };
  const showHost = (item?: Machine) => {
    setHost(item);
    open(item?.id ? '主机设置' : '新增主机');
  };
  const current = h || hosts[0];
  function pop(name: string, e?: React.MouseEvent, item?: Machine) {
    const rect = e?.currentTarget.getBoundingClientRect();
    place({ x: rect?.left || innerWidth / 2 - 158, y: rect?.bottom || 55 });
    setHost(item || current);
    open(name);
  }
  function pick(x: Session) {
    preview(undefined);
    setFsMode(x.files ? 'remote' : 'local');
    collapse((v) => v.filter((id) => id !== x.spec.host?.id));
    showDoc(false);
    activate(x.id);
    close();
    if (x.files && !folds.includes('资源管理器'))
      fold([...folds, '资源管理器']);
    requestAnimationFrame(() => {
      if (!narrow) x.term.focus();
      document
        .querySelector('.tabs .on')
        ?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    });
  }
  function go(spec: Launch) {
    const old =
      spec.remote &&
      tasks.find(
        (x) =>
          x.spec.host?.id === spec.host?.id &&
          x.spec.remote === spec.remote &&
          x.spec.created === spec.created,
      );
    if (old) {
      pick(old);
      if (
        spec.exclusive ||
        !old.online ||
        JSON.stringify(spec.route) !== JSON.stringify(old.spec.route)
      ) {
        old.spec = spec;
        void old.connect();
      }
      return;
    }
    const x = new Session(spec);
    tasks.push(x);
    pick(x);
    update();
    if (spec.host && options(spec.host).monitor && !narrow) monitor(true);
    requestAnimationFrame(() => {
      if (tasks.includes(x)) void x.connect();
    });
  }
  function drop(x: Session) {
    if (doc?.session === x) return warn('请先关闭该会话的编辑器');
    x.detach();
    x.term.dispose();
    tasks.splice(tasks.indexOf(x), 1);
    if (t === x) activate(tasks.at(-1)?.id || '');
    if (!phone && x.spec.mode === 'tmux' && x.spec.host)
      setTimeout(() => void refresh(x.spec.host!, x.spec.route), 450);
    close();
    update();
  }
  function local(distribution?: string, cli?: Launch['cli']) {
    go({
      mode: distribution ? 'wsl' : 'local',
      name: distribution || cli || 'PowerShell',
      dir: distribution ? '' : prefs.home,
      distribution,
      cli,
    });
  }
  function ssh(machine = current, route?: Route) {
    if (!machine) return phone ? showHost() : local();
    go({
      mode: 'ssh',
      host: machine,
      route: route || routes(machine)[0],
      name: machine.name,
      dir: machine.workspace?.directory || '',
    });
  }
  function connect(machine: Machine, e?: React.MouseEvent) {
    const old =
      h?.id === machine.id && t?.online
        ? t
        : tasks
            .slice()
            .reverse()
            .find((x) => x.spec.host?.id === machine.id && x.online);
    if (old) return pick(old);
    const mode = options(machine).mode;
    if (mode === 'ssh') ssh(machine);
    else pop(mode === 'ask' ? '打开终端' : '新建持久终端', e, machine);
  }
  function attach({ entry, row }: Selection, exclusive = false) {
    go({
      mode: 'tmux',
      host: entry.host,
      route: entry.route,
      name: row.name,
      remote: row.id,
      created: row.created,
      dir: row.cwd,
      exclusive,
    });
  }
  function info(s: Selection, e?: React.MouseEvent) {
    e?.preventDefault();
    select(s);
    pop('会话详情', e, s.entry.host);
  }
  function scan(machine = current) {
    if (!machine) return showHost();
    void refresh(
      machine,
      t?.spec.host?.id === machine.id ? t.spec.route : undefined,
    );
  }
  function persist(e?: React.MouseEvent, item = current) {
    if (!item) return showHost();
    pop('新建持久终端', e, item);
  }
  const panelHost = host || current;
  const isDoc = !localView && editingDoc && doc && doc.session === t;
  const dock = [
    '主机设置',
    '新增主机',
    '主机',
    '文件',
    '命令历史',
    '终端',
  ].includes(panel);
  const showMonitor = () => {
    if (narrow) open('主机监控');
    else {
      close();
      monitor(!mon);
      localStorage.setItem('rv-monitor', !mon ? 'yes' : 'no');
    }
  };
  const back = () => {
    if (panel) close();
    else if (localView) preview(undefined);
    else if (tab) settings('');
    else if (zen) focus(false);
    else return false;
    return true;
  };
  useEffect(() => {
    void inventory().catch(warn);
    const resize = () => setNarrow(innerWidth <= 625);
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  useEffect(() => {
    window.rovideBack = back;
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape' && back()) e.preventDefault();
      else if (e.ctrlKey && e.key === ',') {
        e.preventDefault();
        pref();
      } else if (!tab && e.ctrlKey && e.code === 'KeyP') {
        e.preventDefault();
        findHost('');
        open('主机');
      } else if (!tab && e.ctrlKey && e.shiftKey && e.code === 'KeyH') {
        e.preventDefault();
        showHost();
      } else if (!tab && e.ctrlKey && e.code === 'KeyT') {
        e.preventDefault();
        if (e.shiftKey) persist();
        else if (t && !h) local(t.spec.distribution);
        else ssh();
      } else if (!tab && e.altKey && tasks[Number(e.key) - 1]) {
        e.preventDefault();
        pick(tasks[Number(e.key) - 1]);
      }
    }
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  });
  useLayoutEffect(() => {
    const root = screen.current;
    if (!root || !t) return;
    root.append(t.box);
    t.term.options.fontSize = prefs.size;
    let timer = 0,
      raf = 0,
      alive = true;
    const fit = () => {
      if (
        !alive ||
        !t.box.isConnected ||
        t.box.clientWidth < 80 ||
        t.box.clientHeight < 45
      )
        return;
      const dim = t.fit.proposeDimensions();
      if (!dim || dim.cols < 5 || dim.rows < 2) return;
      if (t.term.cols !== dim.cols || t.term.rows !== dim.rows) t.fit.fit();
      t.term.refresh(0, t.term.rows - 1);
    };
    const schedule = () => {
      clearTimeout(timer);
      cancelAnimationFrame(raf);
      timer = window.setTimeout(() => {
        raf = requestAnimationFrame(fit);
      }, 100);
    };
    fit();
    void document.fonts.ready.then(() => {
      if (alive) schedule();
    });
    const observer = new ResizeObserver(schedule);
    observer.observe(t.box);
    return () => {
      alive = false;
      clearTimeout(timer);
      cancelAnimationFrame(raf);
      observer.disconnect();
      t.box.remove();
    };
  }, [t, tab, isDoc, localView]);
  const dot = (x: Session) => (
    <i className={'dot ' + (!x.online ? 'idle' : x.writable ? '' : 'wait')} />
  );
  const matching = hosts.filter((x) =>
    [
      x.name,
      x.username,
      x.group,
      ...(x.tags || []),
      ...routes(x).map((y) => y.target),
    ]
      .join(' ')
      .toLowerCase()
      .includes(needle.trim().toLowerCase()),
  );
  function searchConnect() {
    if (matching[0]) return connect(matching[0]);
    const v = address(needle);
    if (!v) return warn('输入主机名称或 SSH 地址');
    showHost({ ...v, id: '', group: '', identityFile: null, source: 'app' });
  }
  const searchBar = (auto: boolean) => (
    <form
      className="finder"
      onSubmit={(e) => {
        e.preventDefault();
        searchConnect();
      }}
    >
      <Search />
      <input
        className="grow"
        autoFocus={auto}
        value={needle}
        onChange={(e) => findHost(e.target.value)}
        placeholder="搜索主机或粘贴 SSH 地址"
      />
      <kbd>Enter</kbd>
    </form>
  );
  const hostList = (items: Machine[], tree = false) =>
    items.map((x) => {
      const entry = directory.get(x.id);
      const live = tasks.filter((y) => y.spec.host?.id === x.id);
      const children = live.filter(
        (y) =>
          !y.spec.remote ||
          !entry?.items.some(
            (v) => y.spec.remote === v.id && y.spec.created === v.created,
          ),
      );
      const count = children.length + (entry?.items.length || 0);
      const expanded = !closed.includes(x.id);
      return (
        <div key={x.id} className="branch32">
          <div
            className={'hostrow row ' + (x.id === h?.id ? 'sel' : '')}
            onContextMenu={(e) => {
              e.preventDefault();
              pop('主机操作', e, x);
            }}
          >
            {tree && (
              <button
                className="disclose32"
                title={expanded ? '折叠会话' : '展开会话'}
                aria-expanded={expanded}
                onClick={() =>
                  collapse(
                    expanded
                      ? [...closed, x.id]
                      : closed.filter((id) => id !== x.id),
                  )
                }
              >
                {expanded ? <ChevronDown /> : <ChevronRight />}
              </button>
            )}
            <button
              className="grow"
              onClick={(e) => {
                if (e.detail < 2) connect(x, e);
              }}
            >
              <Server />
              <span className="grow">{x.name}</span>
              {count > 0 && <small>{count}</small>}
            </button>
            <button
              title="新开普通终端"
              className="hover"
              onClick={() => ssh(x)}
            >
              <Plus />
            </button>
            <button title="主机操作" onClick={(e) => pop('主机操作', e, x)}>
              <MoreHorizontal />
            </button>
          </div>
          {tree && expanded && (
            <div className="branches32">
              {children.map((y) => (
                <div
                  className={'hostrow row ' + (t === y ? 'current32' : '')}
                  key={y.id}
                >
                  <button className="grow" onClick={() => pick(y)}>
                    {y.spec.mode === 'tmux' ? <Diamond /> : dot(y)}
                    <span>{y.spec.name}</span>
                    <small>{y.spec.mode === 'tmux' ? '持久' : '临时'}</small>
                  </button>
                  <button
                    title={y.spec.mode === 'tmux' ? '分离' : '关闭终端'}
                    onClick={() => drop(y)}
                  >
                    <X />
                  </button>
                </div>
              ))}
              {entry?.items.map((row) => (
                <div
                  key={row.id}
                  className={
                    'hostrow row ' +
                    (t?.spec.remote === row.id && h?.id === x.id
                      ? 'current32'
                      : '')
                  }
                  onContextMenu={(e) => info({ entry, row }, e)}
                >
                  <button
                    className="grow"
                    onClick={() => attach({ entry, row })}
                  >
                    <Diamond className="purple" />
                    <span>{row.name}</span>
                    <small>{row.clients ? '持久' : '已分离'}</small>
                  </button>
                  <button
                    title="会话详情"
                    onClick={(e) => info({ entry, row }, e)}
                  >
                    <MoreHorizontal />
                  </button>
                </div>
              ))}
              {entry?.error && (
                <button
                  className="warn"
                  title={entry.error}
                  onClick={(e) => pop('发现会话', e, x)}
                >
                  无法读取持久会话
                </button>
              )}
            </div>
          )}
        </div>
      );
    });
  const entries = [...directory.values()].filter((v) =>
    hosts.some((x) => x.id === v.host.id),
  );
  const sessions = entries.flatMap((entry) =>
    entry.items.map((row) => ({ entry, row })),
  );
  const sessionList = (
    <>
      {sessions.map((s) => (
        <div
          className={
            'row hostrow ' +
            (s.entry.host.id === h?.id && s.row.id === t?.spec.remote
              ? 'sel'
              : '')
          }
          key={s.entry.host.id + s.row.id}
          onContextMenu={(e) => info(s, e)}
        >
          <button className="grow" onClick={() => attach(s)}>
            <Diamond className="purple" />
            <span className="grow">{s.row.name}</span>
            <small>{s.entry.host.name}</small>
          </button>
          <button title="会话详情" onClick={(e) => info(s, e)}>
            <MoreHorizontal />
          </button>
        </div>
      ))}
      {entries.map((v) =>
        v.busy || v.error ? (
          <button
            title={v.error}
            key={v.host.id}
            onClick={(e) => pop('发现会话', e, v.host)}
          >
            <small className="cut">
              {v.host.name} · {v.busy ? '正在读取…' : '查看连接问题'}
            </small>
          </button>
        ) : null,
      )}
      {!sessions.length && (
        <button onClick={(e) => pop('发现会话', e)}>
          <RefreshCw />
          从主机发现会话
        </button>
      )}
    </>
  );
  const records = history(t?.spec).filter((x) =>
    x.cmd.toLowerCase().includes(query.toLowerCase()),
  );
  const cmds = (limit: number) => (
    <>
      {records.slice(0, limit).map((r, i) => (
        <button
          key={i}
          title={r.name + ' · ' + r.cmd}
          onClick={() => {
            if (t?.writable) {
              showDoc(false);
              t.complete(r.cmd);
              close();
            } else warn('请先连接一个可输入的终端');
          }}
        >
          <Clock3 />
          <span className="mono grow">{r.cmd}</span>
          {limit > 10 && <small>{r.name}</small>}
        </button>
      ))}
      {!records.length && (
        <button onClick={() => pref('命令历史')}>
          <History />
          历史记录设置
        </button>
      )}
    </>
  );
  const remoteFiles =
    t && h ? (
      <Files
        key={t.id}
        t={t}
        edit={(d) => {
          edit(d);
          showDoc(true);
          close();
        }}
        blocked={!!doc}
      />
    ) : (
      <small>连接 SSH 主机后可用</small>
    );
  const files = narrow ? (
    remoteFiles
  ) : (
    <>
      <div className="switch32">
        <button
          className={fsMode === 'local' || !h ? 'on' : ''}
          onClick={() => setFsMode('local')}
        >
          本地
        </button>
        <button
          className={fsMode === 'remote' && h ? 'on' : ''}
          disabled={!h}
          title={h?.name || '连接主机后可用'}
          onClick={() => setFsMode('remote')}
        >
          远程
        </button>
      </div>
      {fsMode === 'remote' && h ? remoteFiles : <LocalTree preview={preview} />}
    </>
  );
  function group(name: string, action: ReactNode, content: ReactNode) {
    const shown = folds.includes(name);
    return (
      <section className={'fold ' + (shown ? 'unfold' : '')}>
        <div className="row">
          <button
            className="grow"
            aria-expanded={shown}
            onClick={() =>
              fold(shown ? folds.filter((x) => x !== name) : [...folds, name])
            }
          >
            {shown ? <ChevronDown /> : <ChevronRight />}
            {name}
          </button>
          {action}
        </div>
        {shown && <div className="contents">{content}</div>}
      </section>
    );
  }
  const cloud = (
    <button title="资料同步" onClick={() => pref('资料同步')}>
      <Cloud />
    </button>
  );
  const heading = t?.spec.name || 'Rovide';
  const tools = (
    <div className="row sidefoot">
      <button className="grow" onClick={() => pref()}>
        <Settings />
        设置
      </button>
      <button title="SSH 密钥库" onClick={() => pref('SSH 密钥库')}>
        <KeyRound />
      </button>
      {cloud}
    </div>
  );
  const right = (
    <Monitor
      stats={stats}
      t={t}
      close={() => {
        monitor(false);
        localStorage.setItem('rv-monitor', 'no');
        close();
      }}
    />
  );
  const popup = notice && (
    <div role="status" className="feedback" onClick={() => warn('')}>
      {notice}
    </div>
  );
  if (tab)
    return (
      <>
        <div id="stage">
          <SettingsPage
            updates={
              <Release
                state={release}
                dirty={
                  !!doc || tasks.some((x) => x.online && x.spec.mode !== 'tmux')
                }
              />
            }
            tab={tab}
            show={settings}
            back={() => settings('')}
          />
        </div>
        {popup}
      </>
    );
  const menu = !dock && !narrow && panel !== '运行状态';
  const launch = (x: Partial<Launch>) => ssh(x.host, x.route);
  const infoCurrent = (e: React.MouseEvent) => {
    if (h && activeRow)
      info({ entry: directory.get(h.id)!, row: activeRow }, e);
    else pop('终端操作', e, h);
  };
  const opened = (
    <>
      {tasks.map((x) => (
        <div className="hostrow row" key={x.id}>
          <button className="grow" onClick={() => pick(x)}>
            {dot(x)}
            <span>{x.spec.name}</span>
            <small>{modes[x.spec.mode]}</small>
          </button>
          <button onClick={() => drop(x)}>
            <X />
          </button>
        </div>
      ))}
    </>
  );
  const inline = dock && !narrow;
  const panelContent = (
    <>
      {' '}
      {panel === '主机监控' ? (
        right
      ) : (
        <>
          <div className="title">
            {dock && !narrow ? (
              <button className="grow" onClick={close}>
                <ArrowLeft />
                <strong>{panel}</strong>
              </button>
            ) : (
              <h2>{panel}</h2>
            )}
            <button onClick={close}>
              <X />
            </button>
          </div>
          <div className="body stack">
            {panel === '主机' && (
              <>
                {searchBar(true)}
                <button className="on" onClick={() => showHost()}>
                  <Plus />
                  新增主机
                </button>
                {hostList(matching)}
                {tools}
              </>
            )}
            {['主机设置', '新增主机'].includes(panel) && (
              <Hosts
                initial={host}
                key={host?.id}
                current={t}
                choose={showHost}
                done={close}
                switchRoute={(r) => ssh(host, r)}
                launch={launch}
                settings={() => pref('SSH 密钥库')}
              />
            )}
            {panel === '打开终端' && (
              <>
                <button onClick={() => ssh(panelHost)}>
                  <SquareTerminal />
                  {panelHost?.name || '本机'} · 普通终端
                </button>
                <button onClick={() => persist(undefined, panelHost)}>
                  <Diamond />
                  新建持久终端
                </button>
                {!phone && (
                  <>
                    <hr />
                    <button onClick={() => local()}>PowerShell</button>
                    {distributions.map((d) => (
                      <button key={d} onClick={() => local(d)}>
                        WSL · {d}
                      </button>
                    ))}
                    <details>
                      <summary>本机 Agent CLI</summary>
                      {(['codex', 'claude', 'gemini'] as const).map((v) => (
                        <button key={v} onClick={() => local(undefined, v)}>
                          {v}
                        </button>
                      ))}
                    </details>
                  </>
                )}
                <hr />
                <button
                  onClick={() => {
                    findHost('');
                    open('主机');
                  }}
                >
                  <Search />
                  连接其他主机
                </button>
              </>
            )}
            {panel === '终端' && (
              <>
                {opened}
                <div className="row spread">
                  <b>持久会话</b>
                  <button onClick={(e) => persist(e)}>
                    <Plus />
                  </button>
                </div>
                {sessionList}
                <button onClick={(e) => pop('发现会话', e)}>
                  查找其他会话
                </button>
                {tools}
              </>
            )}
            {panel === '终端操作' && t && (
              <>
                <b>
                  {t.spec.name} · {t.state}
                </b>
                {h && (
                  <button onClick={(e) => pop('连接线路', e, h)}>
                    连接线路
                  </button>
                )}
                <button
                  onClick={() => {
                    close();
                    t.match(true);
                    t.term.focus();
                  }}
                >
                  命令提示
                </button>
                <button onClick={() => drop(t)}>
                  {t.spec.mode === 'tmux' ? '分离当前终端' : '关闭终端'}
                </button>
              </>
            )}
            {panel === '主机操作' && panelHost && (
              <>
                <b>{panelHost.name}</b>
                <button onClick={() => ssh(panelHost)}>打开普通终端</button>
                <button onClick={() => persist(undefined, panelHost)}>
                  新建持久终端
                </button>
                <button
                  onClick={() => {
                    scan(panelHost);
                    open('发现会话');
                  }}
                >
                  发现持久会话
                </button>
                <button onClick={() => open('连接线路')}>连接线路</button>
                <button onClick={() => showHost(panelHost)}>主机设置</button>
              </>
            )}
            {panel === '连接线路' && panelHost && (
              <>
                {routes(panelHost).map((r, i) => (
                  <button
                    className="line31"
                    key={i}
                    onClick={() => ssh(panelHost, r)}
                  >
                    <Wifi />
                    <span className="grow">
                      {r.name}
                      <small>
                        {r.target}:{r.port} ·{' '}
                        {r.jumpHosts.length ? '跳板' : '直连'}
                      </small>
                    </span>
                    {!i && <small>默认</small>}
                  </button>
                ))}
                <small>通过所选线路新开终端，已有连接保持不变。</small>
                {t?.spec.remote && h?.id === panelHost.id && (
                  <details>
                    <summary>换线路接回当前持久会话</summary>
                    {routes(panelHost).map((r, i) => (
                      <button
                        key={i}
                        onClick={() => go({ ...t.spec, route: r })}
                      >
                        {r.name}
                      </button>
                    ))}
                  </details>
                )}
                <button onClick={() => showHost(panelHost)}>管理线路</button>
              </>
            )}
            {panel === '发现会话' && (
              <>
                <div className="row">
                  <select
                    className="grow"
                    value={panelHost?.id}
                    onChange={(e) => setHost(hosts[e.target.selectedIndex])}
                  >
                    {hosts.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </select>
                  <button className="on" onClick={() => scan(panelHost)}>
                    <RefreshCw />
                    刷新
                  </button>
                </div>
                {panelHost && (
                  <small className="warn">
                    {directory.get(panelHost.id)?.error ||
                      directory.get(panelHost.id)?.version}
                  </small>
                )}
                {sessions.length > 0 && sessionList}
                {panelHost &&
                  directory.get(panelHost.id) &&
                  !directory.get(panelHost.id)?.items.length &&
                  !directory.get(panelHost.id)?.error && (
                    <small>
                      {directory.get(panelHost.id)?.busy
                        ? '正在读取…'
                        : '未发现持久会话'}
                    </small>
                  )}
                {panelHost && (
                  <button onClick={() => ssh(panelHost)}>打开普通终端</button>
                )}
              </>
            )}
            {panel === '新建持久终端' && panelHost && (
              <NewMux initial={panelHost} go={go} current={t} />
            )}
            {panel === '会话详情' && selection && (
              <Details
                s={selection}
                close={close}
                attach={attach}
                drop={drop}
              />
            )}
            {panel === '运行状态' && (
              <Mini
                stats={stats}
                expand={() => {
                  close();
                  monitor(true);
                }}
              />
            )}
            {panel === '命令历史' && (
              <>
                <input
                  autoFocus
                  value={query}
                  onChange={(e) => search(e.target.value)}
                  placeholder="查找所有终端的命令"
                />
                <div className="contents">{cmds(200)}</div>
              </>
            )}
            {panel === '文件' && files}
          </div>
        </>
      )}
    </>
  );
  const expand = (value: boolean) => {
    toggle(value);
    localStorage.setItem('sidebar', value ? 'wide' : 'rail');
    if (!value) close();
  };
  return (
    <>
      <div
        id="stage"
        style={
          {
            '--left': widths[0] + 'px',
            '--right': widths[1] + 'px',
          } as React.CSSProperties
        }
        className={zen ? 'zen' : ''}
        onPointerDown={() => {
          if (panel && !dock) close();
        }}
      >
        <header data-tauri-drag-region="">
          <b className="brand row">
            <SquareTerminal />
            Rovide
          </b>
          <div className="tabs grow" data-tauri-drag-region="">
            {tasks.map((x) => (
              <div
                className={
                  'tab31 row ' + (!localView && t === x && !isDoc ? 'on' : '')
                }
                key={x.id}
              >
                <button onClick={() => pick(x)}>
                  {x.spec.mode === 'tmux' ? <Diamond /> : dot(x)}
                  <span>{x.spec.name}</span>
                </button>
                <button
                  title={x.spec.mode === 'tmux' ? '分离，保留会话' : '关闭终端'}
                  onClick={() => drop(x)}
                >
                  <X />
                </button>
              </div>
            ))}
            {doc && (
              <button
                className={isDoc ? 'on' : ''}
                onClick={() => {
                  preview(undefined);
                  activate(doc.session.id);
                  showDoc(true);
                }}
              >
                {doc.data.path.split('/').pop()}
              </button>
            )}
            <div className="row split">
              <button
                title="新开普通终端 · Ctrl T"
                onClick={() => (t && !h ? local(t.spec.distribution) : ssh())}
              >
                <Plus />
              </button>
              <button title="更多终端" onClick={(e) => pop('打开终端', e)}>
                <ChevronDown />
              </button>
            </div>
          </div>
          <button className="mobile grow" onClick={() => open('终端')}>
            {t && dot(t)}
            <span>{heading}</span>
            <ChevronDown />
          </button>
          <button
            className="desktop"
            title="快速连接 · Ctrl P"
            onClick={() => {
              findHost('');
              open('主机');
            }}
          >
            <Search />
          </button>
          {release.available && (
            <button className="on" onClick={() => pref()}>
              更新 {release.available}
            </button>
          )}
          {cloud}
          <button className="desktop" title="设置" onClick={() => pref()}>
            <Settings />
          </button>
          <button
            title="主机监控"
            className={mon ? 'on' : ''}
            onClick={showMonitor}
          >
            <Activity />
          </button>
          {!phone && '__TAURI_INTERNALS__' in window && (
            <div className="desktop row controls">
              <button onClick={() => getCurrentWindow().minimize()}>
                <Minus />
              </button>
              <button onClick={() => getCurrentWindow().toggleMaximize()}>
                <Square />
              </button>
              <button onClick={() => getCurrentWindow().close()}>
                <X />
              </button>
            </div>
          )}
        </header>
        <div className="work">
          {!narrow && (
            <>
              <nav className="rail32">
                <button
                  aria-label={side || inline ? '折叠侧栏' : '展开侧栏'}
                  title={side || inline ? '折叠侧栏' : '展开侧栏'}
                  onClick={() => expand(!(side || inline))}
                >
                  {side || inline ? <ChevronsLeft /> : <ChevronsRight />}
                </button>
                <button
                  className={inline && panel === '新增主机' ? 'on' : ''}
                  title="新增主机 · Ctrl Shift H"
                  onClick={() => showHost()}
                >
                  <Plus />
                </button>
                {(['主机', '资源管理器', '命令历史'] as const).map(
                  (name, i) => (
                    <button
                      key={name}
                      title={name}
                      className={
                        side && !inline && folds.includes(name)
                          ? 'active32'
                          : ''
                      }
                      onClick={() => {
                        close();
                        expand(true);
                        if (!folds.includes(name)) fold([...folds, name]);
                        requestAnimationFrame(() =>
                          document
                            .querySelectorAll('.explorer .fold')
                            [i]?.scrollIntoView({ block: 'nearest' }),
                        );
                      }}
                    >
                      {[<Server />, <FolderOpen />, <History />][i]}
                    </button>
                  ),
                )}
                <span className="grow" />
                <button title="SSH 密钥库" onClick={() => pref('SSH 密钥库')}>
                  <KeyRound />
                </button>
                <button title="设置" onClick={() => pref()}>
                  <Settings />
                </button>
              </nav>
              {(side || inline) && (
                <aside
                  className={'explorer reveal ' + (inline ? 'inspector32' : '')}
                >
                  {inline ? (
                    <div key={panel} className="inline32">
                      {panelContent}
                    </div>
                  ) : (
                    <>
                      {group(
                        '主机',
                        <>
                          <button
                            title="刷新当前主机的会话"
                            onClick={(e) =>
                              current ? scan() : pop('发现会话', e)
                            }
                          >
                            <RefreshCw />
                          </button>
                          <button title="新增主机" onClick={() => showHost()}>
                            <Plus />
                          </button>
                        </>,
                        hosts.length ? (
                          hostList(hosts, true)
                        ) : (
                          <button onClick={() => showHost()}>
                            <Plus />
                            新增主机
                          </button>
                        ),
                      )}
                      {group('资源管理器', null, files)}
                      {group(
                        '命令历史',
                        <button
                          title="搜索命令"
                          onClick={() => open('命令历史')}
                        >
                          <Search />
                        </button>,
                        cmds(10),
                      )}
                    </>
                  )}
                </aside>
              )}
              {side && !inline && resizeBar(0)}
            </>
          )}
          <main className={t || localView ? '' : 'home31'}>
            {localView ? (
              <>
                <div className="term-head row">
                  <MonitorDot />
                  <span className="grow cut">{localView.path}</span>
                  <small>本地预览</small>
                  <button onClick={() => preview(undefined)}>
                    <X />
                  </button>
                </div>
                <pre className="preview32">{localView.content}</pre>
              </>
            ) : t ? (
              <>
                {' '}
                <div
                  className="term-head row"
                  onTouchStart={(e) => {
                    swipe.current = e.touches[0].clientX;
                  }}
                  onTouchEnd={(e) => {
                    const delta = e.changedTouches[0].clientX - swipe.current;
                    if (t && narrow && Math.abs(delta) > 55)
                      pick(
                        tasks[
                          (tasks.indexOf(t) +
                            (delta < 0 ? 1 : -1) +
                            tasks.length) %
                            tasks.length
                        ],
                      );
                  }}
                >
                  <SquareTerminal className="lav" />
                  <strong className="grow cut">
                    {isDoc && doc
                      ? doc.data.path
                      : t
                        ? (h?.username ? h.username + '@' : '') +
                          (h?.name || heading) +
                          '  ' +
                          (t.spec.dir || '~')
                        : 'Rovide'}
                  </strong>
                  {t && (
                    <>
                      <small>
                        {t.spec.mode === 'tmux' ? 'tmux · ' : ''}
                        {t.state}
                      </small>
                      {t.online && <Elapsed start={t.start} />}
                      <button onClick={infoCurrent}>
                        <MoreHorizontal />
                      </button>
                    </>
                  )}
                  <button onClick={() => focus(!zen)}>
                    {zen ? <Minimize2 /> : <Maximize2 />}
                  </button>
                </div>
                {isDoc && doc ? (
                  <Editor doc={doc} close={() => edit(undefined)} />
                ) : (
                  <>
                    <div ref={screen} className="screen" />
                    <div className="entry">
                      {!!t.suggestions.length && (
                        <div className="suggest">
                          {t.suggestions.map((c, i) => (
                            <button
                              key={c}
                              className={i === t.index ? 'selected' : ''}
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => t.complete(c)}
                            >
                              <History />
                              <span className="mono grow">{c}</span>
                              <kbd>Tab</kbd>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    {!t.online && t.state !== '连接中' ? (
                      <div className="observer row">
                        {t.state}
                        <button
                          className="pri"
                          onClick={() =>
                            t.spec.mode === 'tmux' && !t.spec.remote
                              ? pop('发现会话')
                              : void t.connect()
                          }
                        >
                          <RefreshCw />
                          {t.spec.mode === 'tmux' && !t.spec.remote
                            ? '查找会话'
                            : '重新连接'}
                        </button>
                      </div>
                    ) : narrow && t.writable ? (
                      <Keys key={t.id} t={t} />
                    ) : null}
                  </>
                )}
              </>
            ) : (
              <div className="launch31 stack">
                <div className="brand row">
                  <SquareTerminal />
                  Rovide
                </div>
                {searchBar(!narrow)}
                <div className="row shortcuts">
                  <button onClick={() => showHost()}>
                    <Plus />
                    新增主机
                  </button>
                  {!phone && (
                    <button onClick={() => local()}>
                      <SquareTerminal />
                      本地终端
                    </button>
                  )}
                  <button onClick={(e) => persist(e)}>
                    <Diamond />
                    持久终端
                  </button>
                </div>
                {needle ? (
                  <div>{hostList(matching)}</div>
                ) : (
                  <>
                    {!!sessions.length && (
                      <>
                        <h3>继续工作</h3>
                        {sessionList}
                      </>
                    )}
                    {!!hosts.length && (
                      <>
                        <h3>主机</h3>
                        <div>{hostList(hosts.slice(0, 4))}</div>
                      </>
                    )}
                    {!!recent.length && (
                      <>
                        <h3>最近连接</h3>
                        {recent.slice(0, 5).map((x, i) => (
                          <button
                            className="recent31"
                            key={i}
                            onClick={async (e) => {
                              if (!x.host) return local(x.distribution, x.cli);
                              const v = hosts.find((y) => y.id === x.host?.id);
                              if (!v) return warn('主机已移除');
                              const route =
                                routes(v).find(
                                  (y) => x.route && same(y, x.route),
                                ) || routes(v)[0];
                              if (x.mode === 'tmux') {
                                pop('发现会话', e, v);
                                const entry = await refresh(v, route);
                                const row = entry?.items.find(
                                  (y) => y.name === x.name,
                                );
                                if (entry && row) attach({ entry, row });
                              } else ssh(v, route);
                            }}
                          >
                            <Clock3 />
                            <span className="grow">{x.name}</span>
                            <small>
                              {x.route?.name} · {modes[x.mode]}
                            </small>
                            <ChevronRight />
                          </button>
                        ))}
                      </>
                    )}
                  </>
                )}
              </div>
            )}
          </main>
          {mon && t && !narrow && (
            <>
              {resizeBar(1)}
              {right}
            </>
          )}
        </div>
        <div className="row status">
          <button onClick={(e) => (h ? pop('主机操作', e, h) : open('主机'))}>
            <Wifi />
            {h ? h.name + ' / ' + t?.spec.route?.name : '主机'}
          </button>
          {t && (
            <button onClick={infoCurrent}>
              {t.spec.mode === 'tmux' ? (
                <>
                  <Diamond />
                  {t.spec.name}{' '}
                  {activeRow && ' · ' + activeRow.clients + ' 个客户端'}
                </>
              ) : (
                t.state
              )}
            </button>
          )}
          <span className="grow cut">{activeRow?.cwd || t?.spec.dir}</span>
          <button onClick={() => open('运行状态')}>
            <Activity />
            {stats.data
              ? 'CPU ' +
                Math.round(stats.data.cpuPercent) +
                '%　内存 ' +
                Math.round(
                  (100 * stats.data.memoryUsed) / stats.data.memoryTotal,
                ) +
                '%　' +
                (stats.data.gpus[0]?.percent != null
                  ? 'GPU ' + stats.data.gpus[0].percent + '%　'
                  : '') +
                (stats.data.latency ?? '—') +
                ' ms'
              : '运行状态'}
          </button>
          <button onClick={() => open('运行状态')}>
            代理{' '}
            {stats.results.length
              ? stats.results.every((x) => /^[23]/.test(x))
                ? '正常'
                : '异常'
              : stats.port || '未设置'}
          </button>
          {cloud}
        </div>
        <div className="mobile nav row">
          <button onClick={() => open('终端')}>
            <Layers />
            会话
          </button>
          <button onClick={() => open('文件')}>
            <FolderOpen />
            文件
          </button>
          <button className="pri" onClick={(e) => pop('打开终端', e)}>
            <Plus />
          </button>
          <button onClick={() => open('命令历史')}>
            <History />
            历史
          </button>
          <button
            onClick={() => {
              findHost('');
              open('主机');
            }}
          >
            <Server />
            主机
          </button>
        </div>
      </div>

      {panel && !inline && (
        <dialog
          open
          key={panel}
          className={
            dock
              ? 'dock'
              : menu
                ? 'anchor31'
                : panel === '运行状态'
                  ? 'micro'
                  : ''
          }
          style={
            menu
              ? {
                  left: Math.max(6, Math.min(innerWidth - 334, anchor.x)),
                  top: Math.max(5, Math.min(anchor.y + 4, innerHeight - 425)),
                  maxHeight: Math.min(innerHeight - 12, 414),
                }
              : undefined
          }
        >
          {panelContent}
        </dialog>
      )}
      {popup}
    </>
  );
}
function NewMux({
  initial,
  go,
  current,
}: {
  initial: Machine;
  go: (s: Launch) => void;
  current?: Session;
}) {
  const [host, set] = useState(initial),
    [name, label] = useState('work-' + Date.now().toString(36).slice(-5)),
    [dir, path] = useState(initial.workspace?.directory || ''),
    [r, route] = useState(
      current?.spec.host?.id === initial.id
        ? current.spec.route || routes(initial)[0]
        : routes(initial)[0],
    );
  const error = !validName(name)
    ? '使用英文、数字、短横线或下划线，最多 48 位'
    : directory.get(host.id)?.items.some((x) => x.name === name)
      ? '会话已存在，请从列表接入'
      : dir && !dir.startsWith('/')
        ? '请输入绝对目录或留空'
        : '';
  return (
    <form
      className="stack muxForm"
      onSubmit={(e) => {
        e.preventDefault();
        if (!error) go({ mode: 'tmux', host, route: r, name, dir });
      }}
    >
      <Field name="主机">
        <select
          value={host.id}
          onChange={(e) => {
            const x = hosts[e.target.selectedIndex];
            set(x);
            route(routes(x)[0]);
            path(x.workspace?.directory || '');
          }}
        >
          {hosts.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      </Field>
      {routes(host).length > 1 && (
        <Field name="线路">
          <select
            value={routes(host).findIndex((x) => same(x, r))}
            onChange={(e) => route(routes(host)[e.target.selectedIndex])}
          >
            {routes(host).map((x, i) => (
              <option key={i} value={i}>
                {x.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field name="会话名称">
        <input
          autoFocus
          onFocus={(e) => e.target.select()}
          value={name}
          onChange={(e) => label(e.target.value)}
        />
      </Field>
      <Field name="工作目录">
        <input
          value={dir}
          onChange={(e) => path(e.target.value)}
          placeholder="默认使用主目录"
        />
      </Field>
      <small className={error ? 'warn' : ''}>
        {error || '通过 tmux 运行，关闭标签后仍在服务器上运行。'}
      </small>
      <button className="pri" disabled={!!error}>
        创建终端
      </button>
    </form>
  );
}
function Details({
  s,
  close,
  attach,
  drop,
}: {
  s: Selection;
  close: () => void;
  attach: (s: Selection, exclusive?: boolean) => void;
  drop: (x: Session) => void;
}) {
  const { entry, row } = s;
  const live = tasks.find(
    (x) =>
      x.spec.host?.id === entry.host.id &&
      x.spec.remote === row.id &&
      x.spec.created === row.created,
  );
  const [name, set] = useState(row.name),
    [mode, change] = useState('');
  async function run(action: string) {
    const res = await refresh(entry.host, entry.route, action, row, name);
    if (res && !res.error) {
      if (action === 'kill' && live) {
        live.ended = true;
        drop(live);
      }
      close();
    }
  }
  return (
    <>
      <h3>{row.name}</h3>
      <small>
        {entry.host.name} · {entry.version} · {row.clients} 个客户端
      </small>
      <small>创建于 {new Date(row.created * 1000).toLocaleString()}</small>
      <code>
        {row.program}　{row.cwd}
      </code>
      <hr />
      {mode === 'rename' ? (
        <>
          <input autoFocus value={name} onChange={(e) => set(e.target.value)} />
          <button
            disabled={!validName(name) || entry.busy}
            onClick={() => run('rename')}
          >
            保存名称
          </button>
        </>
      ) : mode === 'kill' ? (
        <>
          <p>
            结束 {row.name} 将关闭此会话的全部窗口，运行中的程序可能丢失进度。
          </p>
          <button
            className="warn"
            disabled={entry.busy}
            onClick={() => run('kill')}
          >
            确认结束会话
          </button>
        </>
      ) : (
        <>
          <button onClick={() => attach(s)}>打开会话</button>
          <button onClick={() => change('rename')}>重命名</button>
          <button onClick={() => attach(s, true)}>
            独占接入并分离其他客户端
          </button>
          {live && <button onClick={() => drop(live)}>分离当前终端</button>}
          <button className="warn" onClick={() => change('kill')}>
            结束会话
          </button>
        </>
      )}
    </>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
