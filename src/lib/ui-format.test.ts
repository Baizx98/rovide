import { describe, it, expect } from 'vitest';
import { formatElapsed, snippetFields } from './ui-format';
describe('compact elapsed units', () => {
  it('uses s, min and h at the boundaries', () => {
    expect(
      [0, 59, 60, 61, 3599, 3600, 3660].map((value) => formatElapsed(value)),
    ).toEqual(['0s', '59s', '1min', '1min 1s', '59min 59s', '1h', '1h 1min']);
  });
});
it('supports clocks, hidden seconds and calendar units', () => {
  expect(formatElapsed(3661, 'units', true)).toBe('1h 1min 1s');
  expect(formatElapsed(3661, 'units', false)).toBe('1h 1min');
  expect(formatElapsed(44642, 'clock', true)).toBe('12:24:02');
  expect(formatElapsed(44642, 'clock', false)).toBe('12:24');
  expect(formatElapsed(59, 'units', false)).toBe('0min');
  expect(formatElapsed(86400 + 3600)).toBe('1d 1h');
  expect(formatElapsed(30 * 86400)).toBe('1m');
  expect(formatElapsed(365 * 86400)).toBe('1y');
});
describe('snippet defaults', () => {
  it('requires only Script and uses the first line as Description', () => {
    expect(snippetFields('', '  ')).toBeNull();
    expect(snippetFields('', 'echo 中文\necho next')).toEqual({
      name: 'echo 中文',
      description: 'echo 中文',
      command: 'echo 中文\necho next',
    });
    expect(snippetFields('My script', 'echo one')?.name).toBe('My script');
  });
});
