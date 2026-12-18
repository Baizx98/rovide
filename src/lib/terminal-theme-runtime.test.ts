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
    start: vi.fn(async (..._args: any[]) => 'pty-real-id'),
    write: vi.fn(async (..._args: any[]) => {}),
    close: vi.fn(async () => {}),
    resize: vi.fn(async () => {}),
    ack: vi.fn(async () => {}),
  };
});
vi.mock('./backend', () => ({
  backend: {
    start: fake.start,
    close: fake.close,
    resize: fake.resize,
    ack: fake.ack,
    write: fake.write,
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
    attachCustomKeyEventHandler = vi.fn();
    buffer = { active: { type: 'normal' }, normal: { baseY: 0 } };
    parsed?: () => void;
    onWriteParsed(callback: () => void) {
      this.parsed = callback;
    }
    data?: (data: string) => void;
    modes = { bracketedPasteMode: true };
    onData(callback: (data: string) => void) {
      this.data = callback;
    }
    paste(value: string) {
      this.data?.(value);
    }
    onResize() {}
    onScroll() {}
    open() {
      this.element = {
        classList: { toggle: vi.fn() },
        getClientRects: () => [],
      };
    }
    writeln() {}
    write = vi.fn((_data: unknown, done?: () => void) => done?.());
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
  disconnectTerminal,
  restoreTerminal,
  queueTerminal,
  useTerminalStatus,
  startBackgroundUpload,
  pasteSnippet,
  runSnippet,
} from './terminal-runtime';
import { bundledThemes } from './bundled-themes';
import { usePreferences, useVaultData } from './ui-store';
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
      const output = [
        'ssh: Could not resolve hostname example.invalid',
        'Connection failed',
      ];
      terminal.buffer.normal.length = output.length;
      terminal.buffer.normal.getLine = (index: number) => ({
        isWrapped: false,
        translateToString: () => output[index],
      });
      terminal.parsed();
      expect(
        useTerminalStatus.getState().sessions['theme-test'].connectionOutput,
      ).toBe(output.join('\n'));
      expect(terminal.options.theme.background).toBe('#FAFAFA');
      usePreferences.getState().set({ terminalTheme: 'dark' });
      expect(terminal.options.theme.background).toBe('#101113');
      usePreferences.getState().set({ terminalTheme: 'light' });
      expect(terminal.options.theme.foreground).toBe('#596579');
      expect(terminal.options.cursorInactiveStyle).toBe('none');
      expect(terminal.options.cursorBlink).toBe(true);
      for (const palette of Object.keys(
        bundledThemes,
      ) as (keyof typeof bundledThemes)[]) {
        usePreferences.getState().set({ palette });
        expect(terminal.options.theme.background).toBe(
          bundledThemes[palette].background,
        );
        expect(terminal.options.theme.foreground).toBe(
          bundledThemes[palette].foreground,
        );
      }
      usePreferences.getState().set({ palette: 'default' });
      const osHandler = terminal.parser.registerOscHandler.mock.calls.find(
        (call: any[]) => call[0] === 778,
      )?.[1];
      osHandler('rovide-os=../invalid');
      expect(
        useVaultData.getState().hostSystems['authorized-host'],
      ).toBeUndefined();
      osHandler('rovide-os=ubuntu');
      expect(useVaultData.getState().hostSystems['authorized-host']).toBe(
        'ubuntu',
      );
      usePreferences.getState().set({
        fontSize: 14,
        lineHeight: 1.6,
        cursorBlink: false,
        scrollback: 10000,
      });
      expect(terminal.options.fontSize).toBe(14);
      expect(terminal.options.lineHeight).toBe(1.6);
      expect(terminal.options.cursorBlink).toBe(false);
      expect(terminal.options.scrollback).toBe(10000);
      terminal.modes.bracketedPasteMode = false;
      expect(() => pasteSnippet('theme-test', 'echo one\necho two')).toThrow(
        usePreferences.getState().language === 'zh-CN'
          ? '未启用括号粘贴'
          : 'Bracketed paste',
      );
      await runSnippet('theme-test', 'echo fixture');
      expect(fake.write.mock.calls.at(-2)?.[1]).toBe('echo fixture');
      expect(fake.write.mock.calls.at(-1)?.[1]).toBe('\r');
      expect(fake.start).toHaveBeenCalledTimes(1);
      expect(fake.close).not.toHaveBeenCalled();
      expect(terminal.reset).toHaveBeenCalledTimes(1);
      terminal.buffer.normal.baseY = 50;
      terminal.parsed();
      expect(terminal.element.classList.toggle).toHaveBeenLastCalledWith(
        'has-scrollback',
        true,
      );
      terminal.buffer.active.type = 'alternate';
      terminal.parsed();
      expect(
        useTerminalStatus.getState().sessions['theme-test'].alternateScreen,
      ).toBe(true);
      expect(terminal.element.classList.toggle).toHaveBeenLastCalledWith(
        'has-scrollback',
        false,
      );
      terminal.buffer.normal.baseY = 0;
      terminal.buffer.active.type = 'normal';
      terminal.parsed();
      expect(
        useTerminalStatus.getState().sessions['theme-test'].alternateScreen,
      ).toBe(false);
      expect(terminal.element.classList.toggle).toHaveBeenLastCalledWith(
        'has-scrollback',
        false,
      );
      detach();
      disposeTerminal('theme-test');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

it('disconnects an Agent PTY without changing a Vault PTY connected to the same host', async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  try {
    fake.start
      .mockResolvedValueOnce('agent-pty')
      .mockResolvedValueOnce('vault-pty');
    fake.close.mockClear();
    queueTerminal('independent-agent', { type: 'ssh', hostId: 'same-host' });
    queueTerminal('independent-vault', { type: 'ssh', hostId: 'same-host' });
    const container = () =>
      ({
        clientWidth: 800,
        clientHeight: 500,
        appendChild: vi.fn(),
      }) as unknown as HTMLElement;
    const a = attachTerminal('independent-agent', container()),
      v = attachTerminal('independent-vault', container());
    for (let i = 0; i < 12; i++) await Promise.resolve();
    const before = useTerminalStatus.getState().sessions['independent-vault'];
    disconnectTerminal('independent-agent');
    expect(fake.close).toHaveBeenCalledWith('agent-pty');
    expect(fake.close).not.toHaveBeenCalledWith('vault-pty');
    expect(useTerminalStatus.getState().sessions['independent-vault']).toEqual(
      before,
    );
    a();
    v();
    disposeTerminal('independent-agent');
    disposeTerminal('independent-vault');
  } finally {
    vi.unstubAllGlobals();
  }
});

it('restores saved tabs disconnected and reconnects without resetting an existing buffer', async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  try {
    const initialStarts = fake.start.mock.calls.length;
    restoreTerminal('restored', 'ssh');
    expect(useTerminalStatus.getState().sessions.restored.status).toBe(
      'closed',
    );
    expect(fake.start).toHaveBeenCalledTimes(initialStarts);
    const terminal = fake.terminals.at(-1);
    const detach = attachTerminal('restored', {
      clientWidth: 800,
      clientHeight: 500,
      appendChild: vi.fn(),
    } as unknown as HTMLElement);
    queueTerminal('restored', { type: 'ssh', hostId: 'host' });
    for (let i = 0; i < 12; i++) await Promise.resolve();
    expect(terminal.reset).toHaveBeenCalledTimes(1);
    disconnectTerminal('restored');
    expect(terminal.reset).toHaveBeenCalledTimes(1);
    queueTerminal('restored', { type: 'ssh', hostId: 'host' });
    for (let i = 0; i < 12; i++) await Promise.resolve();
    expect(terminal.reset).toHaveBeenCalledTimes(1);
    expect(fake.start).toHaveBeenCalledTimes(initialStarts + 2);
    disconnectTerminal('restored');
    expect(terminal.options.disableStdin).toBe(true);
    fake.start.mockRejectedValueOnce(new Error('fixture refused'));
    queueTerminal('restored', { type: 'ssh', hostId: 'host' });
    for (let i = 0; i < 12; i++) await Promise.resolve();
    expect(useTerminalStatus.getState().sessions.restored.status).toBe('error');
    expect(terminal.options.disableStdin).toBe(true);
    expect(terminal.reset).toHaveBeenCalledTimes(1);
    queueTerminal('restored', { type: 'ssh', hostId: 'host' });
    for (let i = 0; i < 12; i++) await Promise.resolve();
    fake.start.mock.calls.at(-1)?.[1]({ type: 'connected' });
    expect(useTerminalStatus.getState().sessions.restored.status).toBe(
      'connected',
    );
    expect(terminal.options.disableStdin).toBe(false);
    expect(terminal.reset).toHaveBeenCalledTimes(1);

    detach();
    disposeTerminal('restored');
    expect(useTerminalStatus.getState().sessions.restored).toBeUndefined();
  } finally {
    vi.unstubAllGlobals();
  }
});

it('drains background output and reattaches the same terminal without rerunning its CLI', async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.useFakeTimers();
  const id = 'background-agent';
  try {
    const container = {
      clientWidth: 800,
      clientHeight: 500,
      appendChild: vi.fn(),
    } as unknown as HTMLElement;
    const previousStarts = fake.start.mock.calls.length;
    fake.start.mockResolvedValueOnce('original-session');
    queueTerminal(id, { type: 'local', directory: 'C:\\work', agent: 'codex' });
    const detach = attachTerminal(id, container);
    const terminal = fake.terminals.at(-1);
    const receive = fake.start.mock.calls.at(-1)![1];
    await vi.advanceTimersByTimeAsync(1);
    detach();
    receive({ type: 'data', data: [65, 66] });
    await vi.advanceTimersByTimeAsync(16);
    expect(useTerminalStatus.getState().sessions[id].unread).toBe(true);
    expect(fake.ack).toHaveBeenCalledWith('original-session', 2);
    const release = attachTerminal(id, container);
    expect(container.appendChild).toHaveBeenCalledWith(terminal.element);
    expect(useTerminalStatus.getState().sessions[id].unread).toBe(false);
    expect(fake.start).toHaveBeenCalledTimes(previousStarts + 1);
    terminal.data('hello');
    await vi.advanceTimersByTimeAsync(1);
    expect(fake.write).toHaveBeenLastCalledWith('original-session', 'hello');
    expect(terminal.reset).toHaveBeenCalledTimes(1);
    release();
  } finally {
    disposeTerminal(id);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it('starts each queued public-key upload without mounting a terminal view', async () => {
  const before = fake.start.mock.calls.length;
  queueTerminal('upload-a', {
    type: 'upload',
    hostId: 'fixture-a',
    privatePath: 'fixture-key',
  });
  queueTerminal('upload-b', {
    type: 'upload',
    hostId: 'fixture-b',
    privatePath: 'fixture-key',
  });
  await Promise.all([
    startBackgroundUpload('upload-a'),
    startBackgroundUpload('upload-b'),
  ]);
  const calls = fake.start.mock.calls.slice(before);
  expect(calls.map((c) => c[0].hostId).sort()).toEqual([
    'fixture-a',
    'fixture-b',
  ]);
  expect(useTerminalStatus.getState().sessions['upload-a'].operation).toBe(
    'upload',
  );
  expect(useTerminalStatus.getState().sessions['upload-b'].operation).toBe(
    'upload',
  );
  disposeTerminal('upload-a');
  disposeTerminal('upload-b');
});

it('combines adjacent VT reads before a terminal render', async () => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  try {
    queueTerminal('frame', { type: 'local' });
    const detach = attachTerminal('frame', {
      clientWidth: 800,
      clientHeight: 500,
      appendChild: vi.fn(),
    } as unknown as HTMLElement);
    await Promise.resolve();
    await Promise.resolve();
    const receive = fake.start.mock.calls.at(-1)![1];
    const terminal = fake.terminals.at(-1);
    expect(terminal.write).toHaveBeenCalledWith(
      expect.stringContaining('Rovide · LOCAL'),
    );
    terminal.write.mockClear();
    const erase = [27, 91, 50, 74];
    const text = [65, 66, 67];
    receive({ type: 'data', data: erase });
    receive({ type: 'data', data: text });
    expect(terminal.write).not.toHaveBeenCalled();
    vi.advanceTimersByTime(16);
    expect(terminal.write).toHaveBeenCalledOnce();
    expect(terminal.write.mock.calls[0][0]).toEqual(
      new Uint8Array([...erase, ...text]),
    );
    expect(fake.ack).toHaveBeenLastCalledWith(
      'pty-real-id',
      erase.length + text.length,
    );
    detach();
    disposeTerminal('frame');
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
