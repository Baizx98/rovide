import { expect, it } from 'vitest';
import { promote } from './routes';
it('swaps endpoints and jump chains without changing the source', () => {
  const h = {
    target: '10.0.0.1',
    port: 22,
    jumpHosts: ['b'],
    workspace: {
      routeName: 'LAN',
      directory: '/a',
      sftp: 'off',
      routes: [
        { name: 'FRP', target: 'example.org', port: 50002, jumpHosts: [] },
      ],
    },
  };
  const next = promote(h, 0)!;
  expect(next.jumpHosts).toEqual([]);
  expect(next.port).toEqual(50002);
  expect(promote(next, 0)).toEqual(h);
  expect(promote(h, 9)).toBeUndefined();
});
