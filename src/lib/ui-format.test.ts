import { describe, it, expect } from 'vitest';
import {
  formatElapsed,
  formatDuration,
  resolveDurationStyle,
  snippetFields,
} from './ui-format';
describe('compact elapsed units', () => {
  it('uses s, min and h at the boundaries', () => {
    expect(
      [0, 59, 60, 61, 3599, 3600, 3660].map((value) => formatElapsed(value)),
    ).toEqual(['0s', '59s', '1min', '1min 1s', '59min 59s', '1h', '1h 1min']);
  });
});
it('preserves older precision preferences and formats long or invalid durations safely', () => {
  expect(resolveDurationStyle(undefined, 'clock', false)).toBe('clock-minutes');
  expect(resolveDurationStyle(undefined, 'units', false)).toBe('units-minutes');
  expect(resolveDurationStyle('compact', 'clock', true)).toBe('compact');
  expect(formatDuration(93784, 'days-clock')).toBe('1d 02:03:04');
  expect(formatDuration(93784, 'clock-seconds')).toBe('26:03:04');
  expect(formatDuration(93784, 'compact')).toBe('1d 2h');
  expect(formatDuration(3661, 'total-minutes')).toBe('61min');
  expect(formatDuration(-1, 'clock-seconds')).toBe('00:00:00');
  expect(formatDuration(Infinity, 'total-seconds')).toBe('0s');
  expect(formatDuration(3661, 'verbose')).toBe('1 hour 1 minute 1 second');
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
