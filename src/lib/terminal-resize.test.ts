import { it, expect, vi } from 'vitest';
import { latestResize } from './terminal-resize';
it('serializes requests and sends only the newest pending dimensions', async () => {
  let release!: () => void;
  const first = new Promise<void>((r) => (release = r));
  const send = vi
    .fn()
    .mockImplementationOnce(() => first)
    .mockResolvedValue(undefined);
  const resize = latestResize(send);
  resize('pty', 80, 24);
  resize('pty', 90, 24);
  resize('pty', 120, 40);
  expect(send).toHaveBeenCalledTimes(1);
  release();
  await first;
  await Promise.resolve();
  expect(send.mock.calls).toEqual([
    ['pty', 80, 24],
    ['pty', 120, 40],
  ]);
});
it('continues with the latest size after a stale request fails', async () => {
  let reject!: (e: Error) => void;
  const first = new Promise((_, r) => (reject = r));
  const send = vi
    .fn()
    .mockImplementationOnce(() => first)
    .mockResolvedValue(undefined);
  const resize = latestResize(send);
  resize('old', 80, 24);
  resize('new', 100, 30);
  reject(Error('closed'));
  await first.catch(() => {});
  await Promise.resolve();
  expect(send.mock.calls.at(-1)).toEqual(['new', 100, 30]);
});
