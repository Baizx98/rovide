import { expect, test } from 'vitest';
import { address, parseList, validName } from '../../workbench/tmux';
test('recognizes externally created sessions and keeps numeric IDs distinct from names', () => {
  const out = parseList(
    'welcome\r\nRV_TMUX tmux 3.4\r\n$0\t123\t2\tbuild server\tpython\t/home/user/my folder\r\n$12\t124\t0\t0\tbash\t/tmp',
  );
  expect(out.items[0]).toEqual({
    id: '0',
    created: 123,
    clients: 2,
    name: 'build server',
    program: 'python',
    cwd: '/home/user/my folder',
  });
  expect(out.items[1].id).toBe('12');
  expect(out.version).toBe('tmux 3.4');
});
test('empty server differs from missing tmux or stale target', () => {
  expect(parseList('RV_TMUX tmux 3.4').items).toEqual([]);
  for (const s of [
    'RV_NO_TMUX',
    'RV_GONE',
    'RV_RENAME',
    'RV_TMUX tmux 3.4\nRV_UNAVAILABLE',
    'banner',
  ])
    expect(() => parseList(s)).toThrow();
});
test('SSH shortcut parses separate user, hostname and port only', () => {
  expect(address('ssh -p 50002 dev@lab.example.org')).toMatchObject({
    username: 'dev',
    target: 'lab.example.org',
    port: 50002,
  });
  expect(address('a@[::1]:3022')?.target).toBe('::1');
  for (const v of [
    'ssh -o anything lab',
    '-bad',
    'user@host;echo',
    'host:65536',
  ])
    expect(address(v)).toBeUndefined();
});
test('only create safe portable session names', () => {
  expect(validName('vision_1-finetune')).toBe(true);
  for (const v of ['-bad', 'x:y', 'x.y', 'x;ls', 'a'.repeat(49), '', 'a\nb'])
    expect(validName(v)).toBe(false);
});
