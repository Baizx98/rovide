import { describe, it, expect } from 'vitest';
import { encodeKey, SHIFT, ALT, CTRL } from '../../mobile/keymap';
describe('terminal accessory', () => {
  it('honors cursor modes and combined modifiers', () => {
    expect(encodeKey('↑', 0, true)).toBe('\x1bOA');
    expect(encodeKey('Home')).toBe('\x1b[H');
    expect(encodeKey('→', CTRL | ALT, true)).toBe('\x1b[1;7C');
    expect(encodeKey('Tab', SHIFT)).toBe('\x1b[Z');
    expect(encodeKey('F1')).toBe('\x1bOP');
    expect(encodeKey('F12', SHIFT)).toBe('\x1b[24;2~');
    expect(encodeKey('Del', CTRL)).toBe('\x1b[3;5~');
  });
  it('encodes editing, shell and tmux keys', () => {
    expect(encodeKey('c', CTRL)).toBe('\x03');
    expect(encodeKey('b', CTRL | ALT)).toBe('\x1b\x02');
    expect(encodeKey('Space', CTRL)).toBe('\0');
    expect(encodeKey('[', CTRL)).toBe('\x1b');
    expect(encodeKey('6', CTRL)).toBe('\x1e');
    expect(encodeKey('v', CTRL)).toBe('\x16');
    expect(encodeKey('f', ALT)).toBe('\x1bf');
    expect(encodeKey('3', SHIFT)).toBe('#');
    expect(encodeKey('中文', CTRL)).toBe('中文');
  });
});
