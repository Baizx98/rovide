import { useEffect, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { listeners, send, type Session } from './bridge';
import {
  ChevronLeft,
  FolderOpen,
  Layers,
  Power,
  RotateCw,
  ScrollText,
} from 'lucide-react';

const keys = [
  ['Esc', '\x1b'],
  ['Tab', '\t'],
  ['⌃C', '\x03'],
  ['↑', '\x1b[A'],
  ['↓', '\x1b[B'],
  ['←', '\x1b[D'],
  ['→', '\x1b[C'],
  ['/', '/'],
  ['-', '-'],
  ['|', '|'],
  ['⌃D', '\x04'],
  ['⌃L', '\x0c'],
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
  const inputBlocked = useRef(false);
  inputBlocked.current = blocked || !visible;
  const ctrl = useRef(false);
  const [armed, arm] = useState(false);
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
      } else if (type === 'connected') update('在线');
      else if (type === 'error') setError(data);
      else if (type === 'exit') update('已断开');
    });
    send('connect', {
      session,
      hostId: s.host.id,
      name: s.name,
      cols: term.cols,
      rows: term.rows,
    });
    term.onData((text) => {
      if (inputBlocked.current) return;
      if (ctrl.current) {
        if (/^[a-z@\[\\\]\^_]$/i.test(text))
          text = String.fromCharCode(text.toUpperCase().charCodeAt(0) & 31);
        ctrl.current = false;
        arm(false);
      }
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
    if (!visible || blocked) {
      ctrl.current = false;
      arm(false);
    }
  }, [visible, blocked]);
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
        onClick={() => terminals.get(s.id)?.focus()}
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
      <div className="accessory" onPointerDown={(e) => e.preventDefault()}>
        <button
          {...swipe}
          aria-label="切换会话"
          className="switcher"
          onClick={switcher}
        >
          <Layers size={16} />
          {count}
        </button>
        <div className="keys">
          <button
            aria-pressed={armed}
            onClick={() => {
              ctrl.current = !armed;
              arm(!armed);
              terminals.get(s.id)?.focus();
            }}
          >
            Ctrl
          </button>
          {keys.map(([label, text]) => (
            <button
              key={label}
              onClick={() => {
                send('write', { session: s.id, text });
                terminals.get(s.id)?.focus();
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
