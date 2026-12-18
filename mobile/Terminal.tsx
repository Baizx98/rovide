import {
  rememberVisible,
  suggestions,
  useRecall,
} from '../src/lib/command-recall';
import { useEffect, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { listeners, request, send, type Session } from './bridge';
import {
  ChevronLeft,
  FolderOpen,
  Layers,
  Power,
  RotateCw,
  ScrollText,
} from 'lucide-react';

import { encodeKey, SHIFT, ALT, CTRL } from './keymap';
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
type Props = {
  s: Session;
  visible: boolean;
  update: (state: Session['state']) => void;
  back: () => void;
  files: () => void;
  close: () => void;
  retry: () => void;
  snippets: () => void;
  count: number;
  position: number;
  blocked: boolean;
  switcher: () => void;
  adjacent: (offset: number) => void;
};
export const terminals = new Map<string, Terminal>();
export default function Console({
  s,
  visible,
  update,
  back,
  files,
  close,
  retry,
  snippets,
  count,
  position,
  blocked,
  switcher,
  adjacent,
}: Props) {
  const drag = useRef<{ x: number; y: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  const updateRef = useRef(update);
  updateRef.current = update;
  const inputBlocked = useRef(false);
  inputBlocked.current = blocked || !visible;

  const recent = useRecall((s) => s.recent);
  const [hints, toggleHints] = useState(false);
  const mods = useRef(0);
  const [armed, arm] = useState(0);
  const [page, setPage] = useState<Page>();
  const [notice, notify] = useState('');
  function change(value: number) {
    mods.current = value;
    arm(value);
  }
  function press(key: string) {
    const term = terminals.get(s.id);
    if (!term || inputBlocked.current || !online) return;
    const text = key.startsWith('Ctrl ')
      ? encodeKey(key.slice(5), CTRL)
      : key === 'Shift Tab'
        ? encodeKey('Tab', SHIFT)
        : encodeKey(key, mods.current, term.modes.applicationCursorKeysMode);
    change(0);
    rememberVisible(term, text);
    send('write', { session: s.id, text });
  }
  async function clipboard(copy: boolean) {
    const term = terminals.get(s.id);
    if (!term || !online || inputBlocked.current) return;
    change(0);
    try {
      if (copy) {
        const text = term.getSelection();
        if (!text) return notify('请先选择终端文字');
        await request('copy', { text, session: s.id });
        notify('已复制');
      } else {
        const text = await request<string>('paste', { session: s.id });
        if (inputBlocked.current || terminals.get(s.id) !== term) return;
        if (text) term.paste(text);
      }
    } catch (e) {
      notify(String(e));
    }
  }
  useEffect(() => {
    if (notice) {
      const timer = setTimeout(() => notify(''), 2400);
      return () => clearTimeout(timer);
    }
  }, [notice]);
  const online = s.state === '在线';
  useEffect(() => {
    const el = box.current!;
    const term = new Terminal({
      fontSize: 13,
      fontFamily: 'monospace',
      cursorBlink: true,
      scrollback: 3000,
      lineHeight: 1.12,
      theme: {
        background: '#101113',
        foreground: '#edeef0',
        cursor: '#ff874e',
        selectionBackground: '#764328',
        green: '#60e5aa',
        blue: '#76b7ff',
        red: '#ff8884',
      },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(el);
    terminals.set(s.id, term);
    if (el.clientWidth && el.clientHeight) fit.fit();
    const session = s.id;
    listeners.set(session, (type, data) => {
      if (type === 'data') {
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
        term.write(bytes, () => send('ack', { session }));
      } else if (type === 'connected') {
        term.writeln(
          '\x1b[1;36m❯_ Rovide · ' + (s.name ? 'tmux' : 'SSH') + '\x1b[0m',
        );
        updateRef.current('在线');
      } else if (type === 'error') setError(data);
      else if (type === 'exit') updateRef.current('已断开');
    });
    send('connect', {
      session,
      hostId: s.host.id,
      name: s.name,
      directory: s.directory,
      cols: term.cols,
      rows: term.rows,
    });
    term.onData((text) => {
      if (inputBlocked.current) return;
      if (mods.current) {
        if (text.length === 1) text = encodeKey(text, mods.current);
        change(0);
      }
      rememberVisible(term, text);
      send('write', { session, text });
    });
    term.onResize((size) => send('resize', { session, ...size }));
    const observer = new ResizeObserver(() => {
      if (el.clientWidth && el.clientHeight) fit.fit();
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      listeners.delete(session);
      terminals.delete(session);
      send('close', { session });
      term.dispose();
    };
  }, [s.id]);
  useEffect(() => {
    if (!visible || blocked || !online) {
      change(0);
      setPage(undefined);
    }
  }, [visible, blocked, online]);
  const swipe = {
    onTouchStart: (e: React.TouchEvent) => {
      const p = e.touches[0];
      drag.current = { x: p.clientX, y: p.clientY };
    },
    onTouchEnd: (e: React.TouchEvent) => {
      const p = e.changedTouches[0];
      const start = drag.current;
      drag.current = null;
      if (!start) return;
      const dx = p.clientX - start.x,
        dy = p.clientY - start.y;
      if (Math.abs(dx) > 58 && Math.abs(dx) > Math.abs(dy) * 1.6)
        adjacent(dx < 0 ? 1 : -1);
    },
  };
  return (
    <section className="console" hidden={!visible}>
      <header {...swipe}>
        <button aria-label="返回工作台" onClick={back}>
          <ChevronLeft />
        </button>
        <button className="grow terminal-title" onClick={switcher}>
          <strong>{s.host.name}</strong>
          <small>
            {s.name ? 'tmux · ' + s.name : 'SSH ' + position}　{s.state}
          </small>
        </button>
        <button disabled={!online} onClick={files} aria-label="SFTP">
          <FolderOpen />
        </button>
        <button disabled={!online} onClick={snippets} aria-label="片段">
          <ScrollText />
        </button>
        <button onClick={close} aria-label="断开">
          <Power />
        </button>
      </header>
      <div
        ref={box}
        className="screen"
        onFocusCapture={() => setPage(undefined)}
        onClick={() => {
          setPage(undefined);
          terminals.get(s.id)?.focus();
        }}
      />
      {(error || s.state === '已断开') && (
        <div className="offline">
          {error || '连接已结束'}
          <button onClick={retry}>
            <RotateCw size={16} />
            {s.name ? '接回' : '重连'}
          </button>
        </div>
      )}
      {notice && (
        <div role="status" className="keyboard-notice">
          {notice}
        </div>
      )}
      <div className="keydeck" onPointerDown={(e) => e.preventDefault()}>
        <div className="accessory">
          <button
            {...swipe}
            aria-label="切换会话"
            className="switcher"
            onClick={switcher}
          >
            <Layers size={16} />
            {count}
          </button>
          {(
            [
              ['Ctrl', CTRL],
              ['Alt', ALT],
              ['Shift', SHIFT],
            ] as const
          ).map(([name, bit]) => (
            <button
              key={name}
              disabled={!online}
              aria-pressed={!!(armed & bit)}
              onClick={() => change(armed ^ bit)}
            >
              {name}
            </button>
          ))}
          <button disabled={!online} onClick={() => clipboard(false)}>
            粘贴
          </button>
          <button
            aria-expanded={!!page}
            onClick={() => {
              if (page) terminals.get(s.id)?.focus();
              else terminals.get(s.id)?.blur();
              setPage(page ? undefined : '字母');
            }}
          >
            {page ? '收起' : '全键'}
          </button>
        </div>
        {hints && (
          <div className="keys">
            <button onClick={() => useRecall.setState({ recent: [] })}>
              清空
            </button>
            {[...new Set([...recent, ...suggestions])].map((c) => (
              <button
                key={c}
                disabled={!online}
                onClick={() => {
                  change(0);
                  terminals.get(s.id)?.paste(c);
                  toggleHints(false);
                }}
              >
                {recent.includes(c) ? '↺ ' : ''}
                {c}
              </button>
            ))}
          </div>
        )}
        <div className="keys">
          <button aria-pressed={hints} onClick={() => toggleHints(!hints)}>
            提示
          </button>
          {quick.map((k) => (
            <button key={k} disabled={!online} onClick={() => press(k)}>
              {k}
            </button>
          ))}
        </div>
        {page && (
          <>
            <div className="keyrow">
              {(Object.keys(pages) as Page[]).map((k) => (
                <button
                  key={k}
                  aria-pressed={page === k}
                  onClick={() => setPage(k)}
                >
                  {k}
                </button>
              ))}
              <button onClick={() => clipboard(true)}>复制</button>
              <button onClick={snippets}>片段</button>
            </div>
            {pages[page].map((row, i) => (
              <div key={i} className="keyrow">
                {row.map((k) => (
                  <button disabled={!online} key={k} onClick={() => press(k)}>
                    {armed & SHIFT && k.length === 1
                      ? encodeKey(k, SHIFT)
                      : k === 'Backspace'
                        ? '⌫'
                        : k === 'Space'
                          ? '空格'
                          : k}
                  </button>
                ))}
              </div>
            ))}
          </>
        )}
      </div>
    </section>
  );
}
