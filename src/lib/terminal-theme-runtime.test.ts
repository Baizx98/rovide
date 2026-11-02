import { describe, expect, it, vi } from 'vitest';
const fake = vi.hoisted(() => {
  const data = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => data.set(k, v),
      removeItem: (k: string) => data.delete(k),
    },
  });
  return {
    terminals: [] as any[],
    start: vi.fn(async () => 'pty-real-id'),
    close: vi.fn(async () => {}),
    resize: vi.fn(async () => {}),
  };
});
vi.mock('./backend', () => ({
  backend: {
    start: fake.start,
    close: fake.close,
    resize: fake.resize,
    ack: vi.fn(),
    write: vi.fn(),
  },
}));
vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    options: any;
    cols = 80;
    rows = 24;
    element: unknown;
    parser = { registerOscHandler: vi.fn() };
    reset = vi.fn();
    focus = vi.fn();
    dispose = vi.fn();
    constructor(options: any) {
      this.options = options;
      fake.terminals.push(this);
    }
    loadAddon() {}
    buffer = { active: { type: 'normal' } };
    parsed?: () => void;
    onWriteParsed(callback: () => void) {
      this.parsed = callback;
    }
    onData() {}
    onResize() {}
    open() {
      this.element = {};
    }
    writeln() {}
    write() {}
  },
}));
vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class {
    fit = vi.fn();
  },
}));
import {
  attachTerminal,
  disposeTerminal,
  queueTerminal,
  useTerminalStatus,
} from './terminal-runtime';
import { usePreferences } from './ui-store';
describe('live terminal theme switching', () => {
  it('recolors an existing xterm without resetting its buffer or reopening its PTY', async () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    try {
      usePreferences.getState().set({ terminalTheme: 'auto' });
      queueTerminal('theme-test', { type: 'ssh', hostId: 'authorized-host' });
      const detach = attachTerminal('theme-test', {
        clientWidth: 800,
        clientHeight: 500,
        appendChild: vi.fn(),
      } as unknown as HTMLElement);
      await Promise.resolve();
      await Promise.resolve();
      const terminal = fake.terminals[0];
      expect(terminal.options.theme.background).toBe('#FAFAFA');
      usePreferences.getState().set({ terminalTheme: 'dark' });
      expect(terminal.options.theme.background).toBe('#17191C');
      usePreferences.getState().set({ terminalTheme: 'light' });
      expect(terminal.options.theme.foreground).toBe('#596579');
      expect(fake.start).toHaveBeenCalledTimes(1);
      expect(fake.close).not.toHaveBeenCalled();
      expect(terminal.reset).toHaveBeenCalledTimes(1);
      terminal.buffer.active.type = 'alternate';
      terminal.parsed();
      expect(
        useTerminalStatus.getState().sessions['theme-test'].alternateScreen,
      ).toBe(true);
      terminal.buffer.active.type = 'normal';
      terminal.parsed();
      expect(
        useTerminalStatus.getState().sessions['theme-test'].alternateScreen,
      ).toBe(false);
      detach();
      disposeTerminal('theme-test');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
