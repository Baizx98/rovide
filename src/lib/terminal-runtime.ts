/// <reference types="vite/client" />
import { rememberVisible } from './command-recall';
import { bundledThemes } from './bundled-themes';
import { latestResize } from './terminal-resize';
import { t } from './i18n';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { create } from 'zustand';
import { backend, type TerminalRequest } from './backend';
import { usePreferences, useVaultData } from './ui-store';
import { terminalDirectory } from './terminal-context';
import {
  currentAppAppearance,
  resolveTerminalAppearance,
  terminalPalettes,
} from './terminal-appearance';

export type TerminalStatus =
  'idle' | 'connecting' | 'connected' | 'running' | 'closed' | 'error';
export interface RuntimeStatus {
  status: TerminalStatus;
  message?: string;
  code?: number | null;
  operation?: TerminalRequest['type'];
  hostId?: string;
  cwd?: string;
  startedAt?: number;
  ptyStartedAt?: number;
  connectedAt?: number;
  username?: string;
  endedAt?: number;
  alternateScreen?: boolean;
  wasConnected?: boolean;
  hasOutput?: boolean;
  unread?: boolean;
  connectionOutput?: string;
}
export const useTerminalStatus = create<{
  sessions: Record<string, RuntimeStatus>;
}>()(() => ({ sessions: {} }));
export function isLive(status?: RuntimeStatus) {
  return (
    !!status && ['connecting', 'running', 'connected'].includes(status.status)
  );
}
export function focusTerminal(id: string) {
  const entry = entries.get(id);
  if (entry && !entry.closed && entry.terminal.element?.getClientRects().length)
    entry.terminal.focus();
}
function update(id: string, status: RuntimeStatus) {
  const previous = useTerminalStatus.getState().sessions[id];
  status.endedAt = ['closed', 'error'].includes(status.status)
    ? (previous?.endedAt ?? Date.now())
    : undefined;
  status.hasOutput ??= previous?.hasOutput;
  status.wasConnected ??= previous?.wasConnected;
  status.cwd ??= previous?.cwd;
  status.startedAt ??= previous?.startedAt;
  status.ptyStartedAt ??= previous?.ptyStartedAt;
  if (status.status !== 'connecting') {
    status.connectedAt ??= previous?.connectedAt;
    status.username ??= previous?.username;
  }
  status.connectionOutput ??= previous?.connectionOutput;
  const request = queued.get(id) ?? entries.get(id)?.request;
  if (request?.type === 'ssh' || request?.type === 'upload')
    status.hostId = request.hostId;
  if (previous?.status !== status.status)
    useVaultData.getState().log({
      category: 'terminal',
      target: status.hostId ?? id,
      event: status.status,
      detail:
        status.code != null
          ? `exit ${status.code}`
          : status.message?.slice(0, 500),
      sessionId: id,
      operation: status.operation,
      directory: status.cwd,
      durationMs:
        ['closed', 'error'].includes(status.status) && status.startedAt
          ? Math.max(0, Date.now() - status.startedAt)
          : undefined,
    });
  useTerminalStatus.setState((s) => ({
    sessions: { ...s.sessions, [id]: status },
  }));
}
interface Entry {
  resize: ReturnType<typeof latestResize>;
  terminal: Terminal;
  fit: FitAddon;
  request?: TerminalRequest;
  sessionId?: string;
  starting: boolean;
  attached: boolean;
  hasStarted: boolean;
  closed: boolean;
  pendingAck: number;
  input: Promise<void>;
  generation: number;
  pendingInput: string[];
  connectionStartLine: number;
}
const entries = new Map<string, Entry>();
const queued = new Map<string, TerminalRequest>();

function entryFor(id: string): Entry {
  let entry = entries.get(id);
  if (entry) return entry;
  const customTheme =
    usePreferences.getState().palette !== 'default'
      ? bundledThemes[
          usePreferences.getState().palette as keyof typeof bundledThemes
        ]
      : undefined;
  const terminal = new Terminal({
    fontFamily: usePreferences.getState().fontFamily,
    fontSize: usePreferences.getState().fontSize,
    lineHeight: usePreferences.getState().lineHeight,
    fontWeight: 400,
    fontWeightBold: 600,
    cursorBlink: usePreferences.getState().cursorBlink,
    cursorInactiveStyle: 'none',
    scrollback: usePreferences.getState().scrollback,
    allowProposedApi: false,
    theme: {
      ...(customTheme ??
        terminalPalettes[
          resolveTerminalAppearance(
            usePreferences.getState().terminalTheme,
            currentAppAppearance(),
          )
        ]),
    },
  });
  const fit = new FitAddon();
  terminal.loadAddon(fit);
  entry = {
    resize: latestResize((session, cols, rows) =>
      backend.resize(session, cols, rows),
    ),
    terminal,
    fit,
    starting: false,
    attached: false,
    hasStarted: false,
    closed: false,
    pendingAck: 0,
    input: Promise.resolve(),
    generation: 0,
    pendingInput: [],
    connectionStartLine: 0,
  };
  entries.set(id, entry);
  terminal.attachCustomKeyEventHandler((event) => {
    if (
      !event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      event.type !== 'keydown'
    )
      return true;
    if (event.code === 'KeyC' && terminal.hasSelection()) {
      // Let WebView dispatch its native copy event to xterm instead of sending SIGINT.
      if (event.shiftKey) {
        event.preventDefault();
        document.execCommand('copy');
      }
      return false;
    }
    return true;
  });
  terminal.parser.registerOscHandler(7, (uri) => {
    const kind = entry!.request?.type;
    const cwd = terminalDirectory(uri, kind === 'local');
    if (
      cwd &&
      (kind === 'local' || kind === 'ssh' || kind === 'wsl') &&
      useTerminalStatus.getState().sessions[id]?.cwd !== cwd
    )
      useTerminalStatus.setState((s) => ({
        sessions: { ...s.sessions, [id]: { ...s.sessions[id], cwd } },
      }));
    return true;
  });
  const scrollState = () =>
    terminal.element?.classList.toggle(
      'has-scrollback',
      terminal.buffer.active.type === 'normal' &&
        terminal.buffer.normal.baseY > 0,
    );
  terminal.onResize(scrollState);
  terminal.onScroll(scrollState);
  terminal.parser.registerOscHandler(778, (data) => {
    if (entry!.request?.type !== 'ssh') return true;
    const username = /^rovide-user=([^\x00-\x1f\x7f]{1,128})$/.exec(data)?.[1];
    if (username)
      useTerminalStatus.setState((s) => ({
        sessions: { ...s.sessions, [id]: { ...s.sessions[id], username } },
      }));
    const os = /^rovide-os=([a-z0-9._-]{1,32})$/.exec(data)?.[1];
    if (os && entry!.request?.type === 'ssh')
      useVaultData.getState().rememberSystem(entry!.request.hostId, os);
    return true;
  });
  terminal.onWriteParsed(() => {
    scrollState();
    const previous = useTerminalStatus.getState().sessions[id];
    if (
      previous &&
      entry!.request?.type === 'ssh' &&
      !previous.wasConnected &&
      typeof terminal.buffer.normal.getLine === 'function'
    ) {
      const buffer = terminal.buffer.normal;
      const lines: string[] = [];
      for (
        let line = Math.max(entry!.connectionStartLine, buffer.length - 200);
        line < buffer.length;
        line++
      ) {
        const value = buffer.getLine(line);
        if (value?.isWrapped && lines.length)
          lines[lines.length - 1] += value.translateToString(true);
        else lines.push(value?.translateToString(true) ?? '');
      }
      const connectionOutput = lines.join('\n').trimEnd().slice(-32768);
      if (connectionOutput !== previous.connectionOutput)
        useTerminalStatus.setState((s) => ({
          sessions: {
            ...s.sessions,
            [id]: { ...s.sessions[id], connectionOutput },
          },
        }));
    }
    const alternateScreen = terminal.buffer.active.type === 'alternate';
    if (previous && previous.alternateScreen !== alternateScreen)
      useTerminalStatus.setState((s) => ({
        sessions: {
          ...s.sessions,
          [id]: { ...s.sessions[id], alternateScreen },
        },
      }));
  });
  terminal.onData((data) => {
    const e = entries.get(id);
    if (!e || e.closed) return;
    rememberVisible(terminal, data);
    if (!e.sessionId) {
      if (e.starting) e.pendingInput.push(data);
      return;
    }
    const sessionId = e.sessionId;
    const generation = e.generation;
    e.input = e.input
      .then(() => {
        if (!e.closed && e.generation === generation)
          return backend.write(sessionId, data);
      })
      .catch((error) => {
        if (entries.get(id) !== e || e.closed || e.generation !== generation)
          return;
        disconnectTerminal(id);
        update(id, {
          status: 'error',
          message: String(error),
          operation: e.request?.type,
        });
      });
  });
  terminal.onResize(({ cols, rows }) => {
    const e = entries.get(id);
    if (e?.sessionId && !e.closed) e.resize(e.sessionId, cols, rows);
  });
  return entry;
}

export function queueTerminal(id: string, request: TerminalRequest) {
  const existing = entries.get(id);
  if (existing && !existing.closed && (existing.sessionId || existing.starting))
    return;
  queued.set(id, request);
  if (useTerminalStatus.getState().sessions[id])
    useTerminalStatus.setState((s) => ({
      sessions: {
        ...s.sessions,
        [id]: { status: 'idle' },
      },
    }));
  update(id, {
    status: request.type === 'ssh' ? 'connecting' : 'running',
    operation: request.type,
    startedAt: Date.now(),
    cwd: 'directory' in request ? request.directory : undefined,
    connectionOutput: '',
    hasOutput: false,
  });
  const entry = entries.get(id);
  if (entry?.terminal.element) void start(id, entry, request);
}
async function start(id: string, entry: Entry, request: TerminalRequest) {
  if (entry.starting || (entry.sessionId && !entry.closed)) return;
  queued.delete(id);
  entry.request = request;
  entry.starting = true;
  entry.closed = false;
  entry.sessionId = undefined;
  entry.pendingAck = 0;
  entry.pendingInput = [];
  entry.input = Promise.resolve();
  const generation = ++entry.generation;
  if (!entry.hasStarted) {
    entry.terminal.reset();
    entry.hasStarted = true;
    entry.connectionStartLine = 0;
  } else
    entry.terminal.write(
      '\x1b[?1049l\x1b[?2004l\x1b[!p\r\n\x1b[0m\x1b[?25h',
      () => {
        entry.connectionStartLine =
          entry.terminal.buffer.normal.baseY +
          entry.terminal.buffer.normal.cursorY;
      },
    );
  update(id, {
    status: request.type === 'ssh' ? 'connecting' : 'running',
    operation: request.type,
    startedAt: Date.now(),
  });
  if (
    request.type === 'local' ||
    request.type === 'wsl' ||
    (request.type === 'ssh' && request.persistentSession)
  )
    entry.terminal.write(
      '\x1b[1;36m❯_ Rovide · ' +
        (request.type === 'ssh' ? 'tmux' : request.type.toUpperCase()) +
        '\x1b[0m\r\n',
    );
  entry.terminal.options.disableStdin = false;
  const cols = Math.max(2, entry.terminal.cols);
  const rows = Math.max(1, entry.terminal.rows);
  const output: number[][] = [];
  let bytes = 0;
  let outputTimer: ReturnType<typeof setTimeout> | undefined;
  // Combine adjacent ConPTY reads before parsing so a clear and its redraw
  // can reach the renderer together. Keep VT bytes and backpressure intact.
  const flushOutput = () => {
    clearTimeout(outputTimer);
    outputTimer = undefined;
    if (entry.generation !== generation || !bytes) return;
    const batch = new Uint8Array(bytes);
    let offset = 0;
    for (const chunk of output) {
      batch.set(chunk, offset);
      offset += chunk.length;
    }
    output.length = 0;
    bytes = 0;
    entry.terminal.write(batch, () => {
      if (entry.generation !== generation) return;
      if (entry.sessionId)
        void backend.ack(entry.sessionId, batch.length).catch(() => {});
      else entry.pendingAck += batch.length;
    });
  };
  try {
    const sessionId = await backend.start(
      request,
      (event) => {
        if (entries.get(id) !== entry || entry.generation !== generation)
          return;
        if (event.type !== 'data') flushOutput();
        if (event.type === 'data') {
          const current = useTerminalStatus.getState().sessions[id];
          if (
            event.data.length &&
            (!current?.hasOutput || (!entry.attached && !current.unread))
          )
            useTerminalStatus.setState((s) => ({
              sessions: {
                ...s.sessions,
                [id]: {
                  ...s.sessions[id],
                  hasOutput: true,
                  unread: !entry.attached,
                },
              },
            }));
          if (event.data.length) {
            output.push(event.data);
            bytes += event.data.length;
            if (bytes >= 128 * 1024) flushOutput();
            else outputTimer ??= setTimeout(flushOutput, 12);
          }
        } else if (event.type === 'connected')
          update(id, {
            status: 'connected',
            wasConnected: true,
            connectedAt: Date.now(),
            operation: request.type,
          });
        else if (event.type === 'error')
          update(id, {
            status: 'error',
            message: event.message,
            operation: request.type,
          });
        else {
          const previous = useTerminalStatus.getState().sessions[id];
          entry.closed = true;
          entry.terminal.options.disableStdin = true;
          const success =
            (request.type === 'keygen' || request.type === 'upload') &&
            event.code === 0;
          update(id, {
            status: event.code === 0 ? 'closed' : 'error',
            code: event.code,
            operation: request.type,
            message:
              previous?.status === 'error' && previous.message
                ? previous.message
                : success
                  ? request.type === 'keygen'
                    ? t('密钥已创建，可回到终端页刷新密钥列表。')
                    : t('公钥已上传。')
                  : t('会话结束，退出码 {0}。', event.code ?? t('未知')),
          });
        }
      },
      cols,
      rows,
    );
    if (
      entry.closed ||
      entries.get(id) !== entry ||
      entry.generation !== generation
    ) {
      await backend.close(sessionId);
      return;
    }
    entry.sessionId = sessionId;
    useTerminalStatus.setState((s) => ({
      sessions: {
        ...s.sessions,
        [id]: { ...s.sessions[id], ptyStartedAt: Date.now() },
      },
    }));
    for (const data of entry.pendingInput.splice(0))
      entry.input = entry.input.then(() => {
        if (!entry.closed && entry.generation === generation)
          return backend.write(sessionId, data);
      });
    await entry.input;
    if (entry.closed || entry.generation !== generation) return;
    if (entry.pendingAck) {
      void backend.ack(sessionId, entry.pendingAck).catch(() => {});
      entry.pendingAck = 0;
    }
    if (cols !== entry.terminal.cols || rows !== entry.terminal.rows)
      entry.resize(sessionId, entry.terminal.cols, entry.terminal.rows);
  } catch (error) {
    if (entries.get(id) !== entry || entry.generation !== generation) return;
    if (entry.sessionId && !entry.closed) disconnectTerminal(id);
    entry.closed = true;
    entry.terminal.options.disableStdin = true;
    update(id, {
      status: 'error',
      message: String(error),
      operation: request.type,
    });
  } finally {
    entry.starting = false;
    const next = queued.get(id);
    if (next && entries.get(id) === entry) void start(id, entry, next);
  }
}

// Public-key exports must start even when their tab is not mounted.
export async function startBackgroundUpload(id: string) {
  const request = queued.get(id) ?? entries.get(id)?.request;
  if (request?.type !== 'upload') throw Error(t('不是公钥上传任务'));
  const entry = entryFor(id);
  await start(id, entry, request);
}
export function attachTerminal(id: string, container: HTMLElement) {
  const entry = entryFor(id);
  entry.attached = true;
  if (useTerminalStatus.getState().sessions[id]?.unread)
    useTerminalStatus.setState((s) => ({
      sessions: { ...s.sessions, [id]: { ...s.sessions[id], unread: false } },
    }));
  if (entry.terminal.element) container.appendChild(entry.terminal.element);
  else entry.terminal.open(container);
  const resize = () => {
    if (container.clientWidth > 0 && container.clientHeight > 0) {
      try {
        entry.fit.fit();
      } catch {
        /* Ignore an intermediate split layout. */
      }
    }
  };
  let pendingFit: ReturnType<typeof setTimeout> | undefined;
  const observer = new ResizeObserver(() => {
    clearTimeout(pendingFit);
    pendingFit = setTimeout(resize, 60);
  });
  observer.observe(container);
  resize();
  const request = queued.get(id);
  if (request) void start(id, entry, request);
  return () => {
    entry.attached = false;
    clearTimeout(pendingFit);
    observer.disconnect();
  };
}
export function disconnectTerminal(id: string) {
  queued.delete(id);
  const entry = entries.get(id);
  if (!entry || entry.closed) return;
  entry.closed = true;
  const generation = ++entry.generation;
  entry.terminal.options.disableStdin = true;
  update(id, {
    status: 'closed',
    message: t('已断开连接。'),
    operation: entry.request?.type,
  });
  if (entry.sessionId)
    void backend.close(entry.sessionId).catch((error) => {
      if (entries.get(id) === entry && entry.generation === generation)
        update(id, { status: 'error', message: String(error) });
    });
}
export function disposeTerminal(id: string) {
  disconnectTerminal(id);
  const entry = entries.get(id);
  entry?.terminal.dispose();
  entries.delete(id);
  queued.delete(id);
  useTerminalStatus.setState((s) => {
    const sessions = { ...s.sessions };
    delete sessions[id];
    return { sessions };
  });
}
// Restoring a saved tab never recreates a remote process implicitly.
export function restoreTerminal(
  id: string,
  operation: TerminalRequest['type'],
) {
  if (hasTerminal(id)) return;
  const entry = entryFor(id);
  entry.closed = true;
  entry.terminal.options.disableStdin = true;
  update(id, {
    status: 'closed',
    operation,
    message: t('会话已断开，按 Enter 重新连接，按 Esc 关闭。'),
  });
}
export function hasTerminal(id: string) {
  return entries.has(id) || queued.has(id);
}
export async function sendConnectionInput(id: string, text: string) {
  const entry = entries.get(id);
  if (
    !entry ||
    entry.closed ||
    !entry.sessionId ||
    useTerminalStatus.getState().sessions[id]?.status !== 'connecting'
  )
    throw Error(t('终端已断开'));
  const session = entry.sessionId,
    generation = entry.generation;
  entry.input = entry.input
    .catch(() => {})
    .then(() => {
      if (entry.closed || entry.generation !== generation)
        throw Error(t('终端已断开'));
      return backend.write(session, text.replace(/[\r\n]/g, '') + '\r');
    });
  await entry.input;
}
export function pasteSnippet(id: string, text: string) {
  const entry = entries.get(id);
  if (!entry || entry.closed || !entry.sessionId)
    throw Error(t('请先选择已连接的终端'));
  const clean = text.replace(/[\r\n]+$/, '');
  if (/[\r\n]/.test(clean) && !entry.terminal.modes.bracketedPasteMode)
    throw Error(t('此终端未启用括号粘贴；多行脚本请使用 Run。'));
  entry.terminal.paste(clean);
  entry.terminal.focus();
}
export async function runSnippet(id: string, text: string) {
  const entry = entries.get(id);
  if (!entry || entry.closed || !entry.sessionId)
    throw Error(t('请先选择已连接的终端'));
  const session = entry.sessionId,
    generation = entry.generation;
  entry.terminal.paste(text.replace(/[\r\n]+$/, ''));
  entry.input = entry.input.then(() => {
    if (entry.closed || entry.generation !== generation)
      throw Error(t('终端已断开'));
    if (useTerminalStatus.getState().sessions[id]?.status === 'error')
      throw Error(t('终端输入失败，请检查连接后重试'));
    return backend.write(session, '\r');
  });
  await entry.input;
  entry.terminal.focus();
}
usePreferences.subscribe((value, previous) => {
  if (
    value.terminalTheme !== previous.terminalTheme ||
    value.palette !== previous.palette
  )
    syncTerminalAppearance();
  if (
    ['fontSize', 'fontFamily', 'lineHeight', 'scrollback', 'cursorBlink'].some(
      (k) =>
        value[k as keyof typeof value] !== previous[k as keyof typeof previous],
    )
  )
    for (const entry of entries.values()) {
      entry.terminal.options.fontSize = value.fontSize;
      entry.terminal.options.fontFamily = value.fontFamily;
      entry.terminal.options.lineHeight = value.lineHeight;
      entry.terminal.options.scrollback = value.scrollback;
      entry.terminal.options.cursorBlink = value.cursorBlink;
      try {
        entry.fit.fit();
      } catch {
        /* A hidden terminal fits when shown. */
      }
    }
});
function syncTerminalAppearance() {
  const prefs = usePreferences.getState();
  const custom =
    prefs.palette !== 'default' ? bundledThemes[prefs.palette] : undefined;
  const appearance = custom
    ? custom.dark
      ? 'dark'
      : 'light'
    : resolveTerminalAppearance(prefs.terminalTheme, currentAppAppearance());
  const theme = custom ?? terminalPalettes[appearance];
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.dataset.terminalTheme = appearance;
    root.dataset.palette = prefs.palette;
    const muted =
      custom?.muted ?? (appearance === 'dark' ? '#BECADA' : '#626F82');
    const border =
      custom?.border ?? (appearance === 'dark' ? '#536174' : '#D8DCDF');
    const colors = {
      '--app-bg': theme.background,
      '--terminal-bg': theme.background,
      '--terminal-fg': theme.foreground,
      '--terminal-muted': muted,
      '--terminal-border': border,
      '--accent':
        custom?.accent ?? (appearance === 'dark' ? '#ADCCF3' : '#3D68A7'),
      '--line': border,
      '--muted': muted,
    };
    for (const [key, value] of Object.entries(colors))
      root.style.setProperty(key, value!);
    root.style.colorScheme = appearance;
  }
  for (const entry of entries.values())
    entry.terminal.options.theme = { ...theme };
}
if (typeof document !== 'undefined') {
  syncTerminalAppearance();
  const observer = new MutationObserver(syncTerminalAppearance);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class', 'data-theme'],
  });
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  media.addEventListener('change', syncTerminalAppearance);
  if (import.meta.hot)
    import.meta.hot.dispose(() => {
      observer.disconnect();
      media.removeEventListener('change', syncTerminalAppearance);
    });
}
