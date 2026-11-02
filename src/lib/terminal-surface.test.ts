import { it, expect, vi } from 'vitest';
vi.hoisted(() => {
  const data = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => data.set(k, v),
      removeItem: (k: string) => data.delete(k),
    },
  });
});
import { terminalIds, VAULT_TERMINALS } from './terminal-surface';
import { initialLayout, useAppStore, type WorkTab } from './store';
it('keeps agent and vault terminals to the same host in disjoint sets, including migrated tabs', () => {
  const tab = (id: string, surface?: 'vault'): WorkTab => ({
    id,
    kind: 'terminal',
    title: id,
    hostId: 'same-host',
    surface,
  });
  const layouts = {
    project: { ...initialLayout(), tabs: [tab('agent')] },
    __global: { ...initialLayout(), tabs: [tab('legacy', 'vault')] },
    [VAULT_TERMINALS]: { ...initialLayout(), tabs: [tab('vault')] },
  };
  expect([...terminalIds(layouts, 'workbench')]).toEqual(['agent']);
  expect([...terminalIds(layouts, 'vault')]).toEqual(['legacy', 'vault']);
});

it('retains the independent Vault terminal owner through persistence rehydration', async () => {
  const id = useAppStore.getState().openTab(VAULT_TERMINALS, 'terminal', {
    title: 'SSH',
    surface: 'vault',
    hostId: 'host',
  });
  await useAppStore.persist.rehydrate();
  expect(
    useAppStore
      .getState()
      .layouts[VAULT_TERMINALS].tabs.some((t) => t.id === id),
  ).toBe(true);
});
