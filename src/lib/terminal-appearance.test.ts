import { describe, expect, it, vi } from 'vitest';
import {
  currentAppAppearance,
  resolveTerminalAppearance,
  terminalPalettes,
} from './terminal-appearance';
describe('terminal appearance', () => {
  it('defaults to the light application shell and honors explicit terminal modes', () => {
    expect(currentAppAppearance()).toBe('light');
    expect(resolveTerminalAppearance('auto', 'light')).toBe('light');
    expect(resolveTerminalAppearance('auto', 'dark')).toBe('dark');
    expect(resolveTerminalAppearance('dark', 'light')).toBe('dark');
    expect(resolveTerminalAppearance('light', 'dark')).toBe('light');
    expect(terminalPalettes.light.background).toBe('#FAFAFA');
    expect(terminalPalettes.light.foreground).toBe('#596579');
  });
  it('follows explicit application theme changes while the OS alone does not change a light app', () => {
    const root = {
      dataset: { theme: 'light' },
      classList: { contains: () => false },
    };
    vi.stubGlobal('document', { documentElement: root });
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    try {
      expect(currentAppAppearance()).toBe('light');
      root.dataset.theme = 'dark';
      expect(currentAppAppearance()).toBe('dark');
      root.dataset.theme = 'system';
      expect(currentAppAppearance()).toBe('dark');
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('provides a complete ANSI palette in both modes', () => {
    for (const palette of Object.values(terminalPalettes)) {
      for (const key of [
        'black',
        'red',
        'green',
        'yellow',
        'blue',
        'magenta',
        'cyan',
        'white',
        'brightBlack',
        'brightRed',
        'brightGreen',
        'brightYellow',
        'brightBlue',
        'brightMagenta',
        'brightCyan',
        'brightWhite',
        'cursor',
        'cursorAccent',
      ] as const)
        expect(palette[key]).toMatch(/^#[\da-f]{6}$/i);
    }
  });
});
