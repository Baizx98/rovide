import { describe, it, expect } from 'vitest';
import { formatElapsed, snippetFields } from './ui-format';
describe('compact elapsed units', () => {
  it('uses s, min and h at the boundaries', () => {
    expect([0, 59, 60, 61, 3599, 3600, 3660].map(formatElapsed)).toEqual([
      '0s',
      '59s',
      '1min',
      '1min 1s',
      '59min 59s',
      '1h',
      '1h 1min',
    ]);
  });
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
