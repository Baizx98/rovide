import { test, expect } from 'vitest';
import { merge, seal, unseal } from '../../workbench/historyCrypto';
test('history is authenticated, deduplicated, strips private metadata and rejects control codes', async () => {
  const x = { cmd: 'echo 隐私', name: 'lab', at: 123, dir: '/private' };
  const rows = merge([x, { ...x, at: 124 }, { ...x, cmd: 'ls\r' }]);
  expect(rows).toEqual([{ cmd: x.cmd, name: 'lab', at: 124 }]);
  const text = await seal('test-passphrase', rows);
  expect(text).not.toContain(x.cmd);
  expect(await unseal('test-passphrase', text)).toEqual(rows);
  await expect(unseal('not-the-passphrase', text)).rejects.toThrow();
});
