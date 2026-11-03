import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ invoke: vi.fn(), native: true }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: mocks.invoke,
  isTauri: () => mocks.native,
}));
beforeEach(() => {
  vi.resetModules();
  mocks.invoke.mockReset();
  mocks.native = true;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: vi.fn(() => null),
      removeItem: vi.fn(),
      setItem: vi.fn(),
    },
  });
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());
it('migrates legacy UI data only when the native record is absent', async () => {
  const old = '{"state":{"fontSize":14},"version":1}';
  vi.mocked(localStorage.getItem).mockImplementation((k) =>
    k === 'rovide:preferences' ? old : null,
  );
  mocks.invoke.mockImplementation(
    async (command: string, args: { key: string }) =>
      command === 'read_ui_state'
        ? args.key === 'rovide:config'
          ? 'native config'
          : null
        : undefined,
  );
  const { initializeStorage, appStorage } = await import('./app-storage');
  await initializeStorage();
  expect(appStorage.getItem('rovide:preferences')).toBe(old);
  expect(appStorage.getItem('rovide:config')).toBe('native config');
  expect(mocks.invoke).toHaveBeenCalledWith('write_ui_state', {
    key: 'rovide:preferences',
    value: old,
  });
  expect(
    mocks.invoke.mock.calls.filter(
      (c) => c[0] === 'write_ui_state' && c[1].key === 'rovide:config',
    ),
  ).toHaveLength(0);
});
it('retains failed writes for an explicit retry and persists the newest value', async () => {
  mocks.invoke.mockResolvedValue(undefined);
  const { appStorage, flushStorage } = await import('./app-storage');
  appStorage.setItem('rovide:preferences', 'old');
  appStorage.setItem('rovide:preferences', 'new');
  mocks.invoke.mockRejectedValueOnce(Error('disk full'));
  await expect(flushStorage()).rejects.toThrow('disk full');
  await flushStorage();
  expect(mocks.invoke).toHaveBeenLastCalledWith('write_ui_state', {
    key: 'rovide:preferences',
    value: 'new',
  });
  expect(appStorage.getItem('rovide:preferences')).toBe('new');
});
