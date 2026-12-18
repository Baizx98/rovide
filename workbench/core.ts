import { Channel } from '@tauri-apps/api/core';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import {
  backend,
  call,
  type Host,
  type PublicKey,
  type TerminalRequest,
} from '../src/lib/backend';
import { request, send, listeners } from '../mobile/bridge';
import { encodeKey } from '../mobile/keymap';

export const phone = !!window.RovideNative;
export type Machine = Host & { keyRef?: string; hasPassword?: boolean };
type History = {
  cmd: string;
  name: string;
  at: number;
  host?: string;
  dir?: string;
};
export type Mode = 'ssh' | 'local' | 'wsl' | 'tmux';
export const modes = {
  ssh: '普通',

  local: '本机',
  wsl: 'WSL',
  tmux: 'tmux',
};
export type Route = {
  name: string;
  target: string;
  port: number;
  jumpHosts: string[];
};
export const routes = (h: Machine): Route[] => [
  {
    name: h.workspace?.routeName || 'SSH',
    target: h.target,
    port: h.port || 22,
    jumpHosts: h.jumpHosts || [],
  },
  ...(h.workspace?.routes || []),
];
export type Launch = {
  route?: Route;
  host?: Machine;
  mode: Mode;
  name: string;
  dir: string;
  remote?: string;
  created?: number;
  exclusive?: boolean;
  cli?: 'codex' | 'claude' | 'gemini';
  distribution?: string;
};
export const message = (e: unknown) =>
  e instanceof Error ? e.message : String(e);
export function load<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem('rv3:' + key) ?? 'null') ?? fallback;
  } catch {
    return fallback;
  }
}
export function save(key: string, data: unknown) {
  localStorage.setItem('rv3:' + key, JSON.stringify(data));
}
export const prefs = load('prefs', {
  size: phone ? 13 : 14,
  monitor: false,
  welcome: true,
  history: false,
  home: '',
});
export const hosts: Machine[] = [],
  keys: PublicKey[] = [];
export let distributions: string[] = [];
let revision = 0;
const subscriptions = new Set<() => void>();
export function subscribe(fn: () => void) {
  subscriptions.add(fn);
  return () => {
    subscriptions.delete(fn);
  };
}
export function version() {
  return revision;
}
export function update() {
  revision++;
  subscriptions.forEach((f) => f());
}
export let notice = '';
let timer: number;
export function warn(e: unknown) {
  notice = message(e);
  clearTimeout(timer);
  timer = window.setTimeout(() => {
    notice = '';
    update();
  }, 6000);
  update();
}
export let localHome = '';
export async function inventory() {
  if (phone) {
    const data = await request('overview');
    hosts.splice(
      0,
      hosts.length,
      ...data.hosts.map((h) => ({
        ...h,
        identityFile: null,
        source: 'app' as const,
      })),
    );
    keys.splice(
      0,
      keys.length,
      ...data.keys.map((k) => ({ publicKey: '', ...k, privatePath: k.id })),
    );
  } else {
    const h = await backend.hosts();
    hosts.splice(0, hosts.length, ...h.hosts);
    keys.splice(0, keys.length, ...(await backend.keys()));
    const env = await backend.environments();
    localHome = env.localHome;
    distributions = env.wslDistributions;
  }
  update();
}
export async function storeHost(h: Machine, password = '') {
  if (phone)
    await request('save', {
      value: {
        ...h,
        password,
        keyRef: h.keyRef || '',
        username: h.username || '',
        port: h.port || 22,
        jumpHosts: h.jumpHosts || [],
      },
    });
  else
    await backend.saveHost(
      { ...h, username: h.username?.trim() || null },
      password || undefined,
    );
  await inventory();
}
const bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const memories = new Map<string, History[]>();
export const history = (spec?: Launch) =>
  Array.from(memories, ([id, rows]) => rows.map((row) => ({ ...row, id })))
    .flat()
    .sort((a, b) => {
      const score = (x: History) =>
        spec && x.host === spec.host?.id ? (x.dir === spec.dir ? 2 : 1) : 0;
      return score(b) - score(a) || b.at - a.at;
    });
export const deviceHistory = (cmd: string, name: string, spec: Launch) => {
  if (
    !cmd.trim() ||
    cmd.startsWith(' ') ||
    cmd.length > 512 ||
    /[\x00-\x1f\x7f]|pass(word|phrase)?|token|secret|credential|api.?key|authorization|bearer|private.?key|:\/\/[^ ]+@|[A-Za-z0-9_-]{32,}/i.test(
      cmd,
    )
  )
    return;
  memories.set(
    'local',
    [
      { cmd, name, host: spec.host?.id, dir: spec.dir, at: Date.now() / 1000 },
      ...(memories.get('local') || []).filter((r) => r.cmd !== cmd),
    ].slice(0, 200),
  );
  update();
};
export function clearLocal() {
  memories.delete('local');
  update();
}
export const tasks: Session[] = [];
export const recent = load<Launch[]>('recent', []).filter(
  (x) => x.mode in modes,
);
function record(spec: Launch) {
  const entry = {
    ...spec,
    exclusive: false,
    host: spec.host ? ({ id: spec.host.id } as Machine) : undefined,
  };
  const same = recent.findIndex(
    (t) =>
      t.name === spec.name &&
      t.host?.id === spec.host?.id &&
      t.mode === spec.mode,
  );
  if (same >= 0) recent.splice(same, 1);
  recent.unshift(entry);
  recent.length = Math.min(recent.length, 40);
  save('recent', recent);
}

class Transport {
  id = '';
  closed = false;
  chain = Promise.resolve();

  write(s: string) {
    this.chain = this.chain
      .then(async () => {
        if (!this.id || this.closed) return;
        if (phone)
          send('write', {
            session: this.id,
            text: s,
          });
        else await backend.write(this.id, s);
      })
      .catch(warn);
  }
  close() {
    this.closed = true;
    if (!this.id) return;
    if (phone) {
      listeners.delete(this.id);
      send('close', { session: this.id });
    } else void backend.close(this.id).catch(() => {});
  }
  async start(
    spec: Launch,
    cols: number,
    rows: number,

    output: (data: Uint8Array, ack: () => void) => void,
    connected: () => void,
    exit: (reason: string) => void,
  ) {
    const hostId = spec.host?.id || '';
    let error = '';
    if (phone) {
      const session = crypto.randomUUID();
      this.id = session;
      listeners.set(session, (type, data) => {
        if (this.closed) return;
        if (type === 'data') {
          const ack = () => send('ack', { session });
          return output(bytes(data), ack);
        } else if (type === 'connected') connected();
        else if (type === 'error') {
          error = data;
          warn(data);
        } else if (type === 'exit') {
          listeners.delete(session);
          exit(error);
        }
      });
      send('connect', {
        session,
        hostId,
        route: spec.route,
        tmuxId: spec.remote,
        tmuxCreated: spec.created,
        exclusive: spec.exclusive,
        name: spec.mode === 'tmux' ? spec.name : '',
        directory: spec.dir,
        cols,
        rows,
      });
    } else {
      const directory = spec.mode === 'tmux' ? spec.dir : spec.dir || undefined;
      const req: TerminalRequest =
        spec.mode === 'local'
          ? { type: 'local', directory, agent: spec.cli }
          : spec.mode === 'wsl'
            ? { type: 'wsl', directory, distribution: spec.distribution! }
            : {
                type: 'ssh',
                hostId,
                directory,
                persistentSession: spec.mode === 'tmux' ? spec.name : undefined,
              };
      let early = 0;
      const receiveRaw = (
        event: import('../src/lib/backend').TerminalEvent,
      ) => {
        if (this.closed) return;
        if (event.type === 'connected') connected();
        else if (event.type === 'data')
          output(Uint8Array.from(event.data), () => {
            if (this.id)
              void backend.ack(this.id, event.data.length).catch(() => {});
            else early += event.data.length;
          });
        else if (event.type === 'error') {
          error = event.message;
          warn(error);
        } else if (event.type === 'exit') exit(error);
      };
      if (req.type === 'ssh') {
        const onEvent = new Channel<
          import('../src/lib/backend').TerminalEvent
        >();
        onEvent.onmessage = receiveRaw;
        this.id = await call<string>('connect_ssh', {
          hostId,
          route: spec.route,
          cols,
          rows,
          directory,
          persistentSession: req.persistentSession,
          tmuxId: spec.remote,
          tmuxCreated: spec.created,
          exclusive: spec.exclusive,
          onEvent,
        });
      } else this.id = await backend.start(req, receiveRaw, cols, rows);
      if (early) void backend.ack(this.id, early);
      if (!spec.host && !this.closed) connected();
    }
    if (this.closed) this.close();
  }
}

export class Session {
  id = crypto.randomUUID();
  term = new Terminal({
    fontFamily: 'Consolas, "Cascadia Mono", monospace',
    fontSize: prefs.size,
    lineHeight: 1.4,
    cursorBlink: true,
    cursorStyle: 'block',
    scrollback: 8000,
    theme: {
      background: '#141725',
      foreground: '#e1e4f8',
      cursor: '#bfb0ff',
      selectionBackground: '#494476',
      green: '#6ee2b8',
      blue: '#a6b3ff',
      yellow: '#ffca80',
      cyan: '#76d9dc',
    },
  });
  fit = new FitAddon();
  box = document.createElement('div');
  link?: Transport;
  state = '等待连接';
  online = false;
  ended = false;

  start = Date.now();
  inputMode = 0;
  prefix = '';
  suggestions: string[] = [];
  index = 0;
  files = false;
  path = '';

  get writable() {
    return this.online;
  }
  constructor(public spec: Launch) {
    this.files = spec.host?.workspace?.sftp === 'auto';
    this.path = spec.dir;
    this.term.loadAddon(this.fit);
    this.box.className = 'consoleSurface';
    this.term.open(this.box);
    this.term.onWriteParsed(() => {
      const b = this.term.buffer.active;
      const line =
        (b.type === 'normal' || this.spec.mode === 'tmux') && this.writable
          ? b.getLine(b.baseY + b.cursorY)?.translateToString(true) || ''
          : '';
      const p = line.match(/[$#>❯%] (\S.{0,510})$/u)?.[1] || '';
      if (this.prefix !== p) {
        this.prefix = p;
        this.match();
      }
    });
    this.term.onResize(() => this.resize());
    this.term.onData((text) => {
      if (this.inputMode) {
        text = encodeKey(text, this.inputMode);
        this.inputMode = 0;
        update();
      }
      this.input(text);
    });
    this.term.attachCustomKeyEventHandler((e) => {
      if (
        (e.ctrlKey && e.shiftKey && ['KeyP', 'KeyT'].includes(e.code)) ||
        (e.ctrlKey && e.key === ',') ||
        (e.altKey && /^[1-9]$/.test(e.key))
      )
        return false;
      if (
        e.ctrlKey &&
        (['KeyT', 'KeyP'].includes(e.code) || (e.shiftKey && e.code === 'KeyH'))
      )
        return false;
      if (e.type !== 'keydown' || e.isComposing) return true;
      if (
        e.ctrlKey &&
        e.key.toLowerCase() === 'c' &&
        this.term.hasSelection()
      ) {
        document.execCommand('copy');
        return false;
      }
      if (e.ctrlKey && e.shiftKey && e.code === 'KeyR') {
        e.preventDefault();
        this.match(true);
        return false;
      }
      if (
        this.suggestions.length &&
        ['Tab', 'Escape', 'ArrowDown', 'ArrowUp'].includes(e.key)
      ) {
        e.preventDefault();
        if (e.key === 'Tab') this.complete(this.suggestions[this.index]);
        else if (e.key === 'Escape') this.reset();
        else
          this.index =
            (this.index +
              (e.key === 'ArrowDown' ? 1 : -1) +
              this.suggestions.length) %
            this.suggestions.length;
        update();
        return false;
      }
      return true;
    });
  }
  size() {
    return { cols: this.term.cols, rows: this.term.rows };
  }
  private resizing = Promise.resolve();
  resize() {
    const link = this.link;
    if (!link?.id || link.closed) return;
    if (phone) send('resize', { session: link.id, ...this.size() });
    else {
      const { cols, rows } = this.size();
      this.resizing = this.resizing
        .then(async () => {
          if (
            link === this.link &&
            !link.closed &&
            this.term.cols === cols &&
            this.term.rows === rows
          )
            await backend.resize(link.id, cols, rows);
        })
        .catch(() => {});
    }
  }
  reset() {
    this.prefix = '';
    this.suggestions = [];
    this.index = 0;
    this.inputMode = 0;
  }
  match(force = false) {
    const p = this.prefix;
    this.suggestions =
      this.writable && (p || force)
        ? [...new Set(history(this.spec).map((x) => x.cmd))]
            .filter((c) => c.startsWith(p) && c !== p)
            .slice(0, 5)
        : [];
    this.index = 0;
    update();
  }
  complete(cmd: string) {
    if (!this.writable) return warn('请先连接终端');
    if (/[\x00-\x1f\x7f]/.test(cmd)) return warn('命令包含控制字符');
    if (this.prefix && !cmd.startsWith(this.prefix))
      return warn('请先清空当前命令行');
    const tail = cmd.startsWith(this.prefix)
      ? cmd.slice(this.prefix.length)
      : cmd;
    this.reset();
    this.term.paste(tail);
    this.suggestions = [];
    this.term.focus();
    update();
  }
  input(text: string) {
    const link = this.link;
    if (!link || link.closed || !text) return;
    if (!this.online) {
      link.write(text);
      return;
    }
    const b = this.term.buffer.active;
    if (b.type === 'normal' || this.spec.mode === 'tmux') {
      const line =
        b.getLine(b.baseY + b.cursorY)?.translateToString(true) || '';
      const visible = line.match(/(?:^|[\w\s~:.\\/\-])[$#>❯%] (\S.{0,511})$/u);
      if (text === '\r') {
        if (
          (this.spec.host ? options(this.spec.host).history : prefs.history) &&
          visible
        )
          deviceHistory(visible[1], this.spec.name, this.spec);
        this.reset();
        update();
      }
    } else this.reset();
    link.write(text);
  }
  detach() {
    this.link?.close();
    this.online = false;

    this.state = this.spec.mode === 'tmux' ? '已分离' : '已断开';
    this.reset();
    update();
  }
  async connect() {
    this.link?.close();
    this.reset();

    this.online = false;
    this.ended = false;
    this.state = '连接中';
    const link = new Transport();
    this.link = link;

    update();
    if (prefs.welcome)
      this.term.writeln(
        '\x1b[38;5;147m╭──╮  Rovide\x1b[0m  ·  ' +
          modes[this.spec.mode] +
          '\r\n\x1b[38;5;147m│❯_│\x1b[0m  ' +
          (this.spec.host?.name || '本地终端').replace(/[\x00-\x1f\x7f]/g, '') +
          '\r\n\x1b[38;5;147m╰──╯  Ctrl Shift R · 历史提示  /  Tab · 补全\x1b[0m\r\n',
      );
    const exit = (reason: string) => {
      if (link !== this.link || link.closed) return;
      this.online = false;

      this.state = this.ended ? '已结束' : '已断开';
      this.reset();
      if (reason) this.term.writeln('\r\n' + reason.replace(/\x1b/g, ''));
      link.close();
      if (!phone && this.spec.host && this.spec.mode === 'tmux')
        void refresh(this.spec.host, this.spec.route);
      update();
    };
    const connected = () => {
      if (link.closed) return;
      this.online = true;
      this.state = '已连接';
      this.start = Date.now();
      this.resize();
      this.spec.exclusive = false;
      record(this.spec);
      const h = this.spec.host;
      if (h && (this.spec.mode === 'tmux' || options(h).auto))
        window.setTimeout(() => {
          if (!link.closed) void refresh(h, this.spec.route);
        }, 450);
      update();
    };
    await link
      .start(
        this.spec,
        this.term.cols,
        this.term.rows,
        (data, ack) => this.term.write(data, ack),
        connected,
        exit,
      )
      .catch((e) => exit(message(e)));
  }
}

import { parseList, type Mux } from './tmux';
export const options = (h: Machine) =>
  load('terminal:' + h.id, {
    mode: 'ssh',
    auto: true,
    monitor: false,
    history: prefs.history,
  });
export type Index = {
  host: Machine;
  route: Route;
  items: Mux[];
  version: string;
  error: string;
  busy: boolean;
};
export const directory = new Map<string, Index>();
export async function refresh(
  host: Machine,
  route = routes(host)[0],
  action = 'list',
  row?: Mux,
  name = '',
) {
  const previous = directory.get(host.id);
  const entry = {
    host,
    route,
    items: previous?.items || [],
    version: previous?.version || '',
    error: '',
    busy: true,
  };
  directory.set(host.id, entry);
  update();
  const match = tasks.filter(
    (x) =>
      x.spec.host?.id === host.id &&
      JSON.stringify(x.spec.route) === JSON.stringify(route) &&
      x.online,
  );
  const args = {
    hostId: host.id,
    route,
    action,
    name,
    created: String(row?.created || 0),
    target: row?.id || '',
    session: match[0]?.link?.id,
  };
  try {
    const result = parseList(
      await (phone
        ? request<string>('tmux', args)
        : call<string>('tmux_control', args)),
    );
    if (directory.get(host.id) !== entry) return;
    Object.assign(entry, result);
    for (const t of tasks.filter(
      (x) => x.spec.mode === 'tmux' && x.spec.host?.id === host.id,
    )) {
      const found = result.items.find((r) =>
        t.spec.remote ? r.id === t.spec.remote : r.name === t.spec.name,
      );
      if (found && (!t.spec.created || t.spec.created === found.created)) {
        t.spec.remote = found.id;
        t.spec.created = found.created;
        t.spec.name = found.name;
      }
    }
  } catch (e) {
    entry.error = message(e);
    if (action !== 'list') warn(e);
  } finally {
    entry.busy = false;
    update();
  }
  return entry;
}

export function acceptHistory(rows: History[]) {
  const old = memories.get('local') || [];
  memories.set(
    'local',
    rows.map((x) => old.find((o) => o.cmd === x.cmd && o.at === x.at) || x),
  );
  update();
}
