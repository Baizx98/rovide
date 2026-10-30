import { describe, it, expect, vi, beforeEach } from 'vitest';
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
import { useVaultTabs, panels, migrateVaultTree } from './vault-tabs';
import { useDockStore } from './dock-store';
import { group, groups, movePanel, validDock } from './dock';
beforeEach(() => {
  useVaultTabs.setState({ scopes: [], active: undefined, initialized: false });
  useDockStore.setState({ layouts: {} });
});
describe('Vault top level tabs', () => {
  it('opens independent New and terminal tabs without sharing pane groups', () => {
    const a = useVaultTabs.getState().open('picker:new');
    const b = useVaultTabs.getState().open('terminal:b');
    expect(a).not.toBe(b);
    expect(panels(useDockStore.getState().layouts[a])).toEqual(['picker:new']);
    expect(useVaultTabs.getState().active).toBe(b);
  });
  it('merges a terminal into a split tab and restores it without replacing its identity', () => {
    const tabs = useVaultTabs.getState();
    const a = tabs.open('terminal:a'),
      b = tabs.open('terminal:b');
    const target = useDockStore.getState().layouts[b];
    tabs.merge(a, 'terminal:a', b, groups(target)[0].id, 'center');
    const split = useDockStore.getState().layouts[b];
    expect(validDock(split)).toBe(true);
    expect(groups(split)).toHaveLength(2);
    expect(useVaultTabs.getState().scopes).toEqual([b]);
    tabs.restore(b, 'terminal:a');
    expect(useVaultTabs.getState().scopes).toHaveLength(2);
    expect(panels(useDockStore.getState().layouts[b])).toEqual(['terminal:b']);
    expect(
      panels(useDockStore.getState().layouts[useVaultTabs.getState().active!]),
    ).toEqual(['terminal:a']);
  });
  it('preserves visible legacy splits and migrates hidden leaf tabs to their own top tabs', () => {
    const root = group(['terminal:a', 'terminal:extra'], 'terminal:a');
    const tree = movePanel(root, 'terminal:b', root.id, 'right');
    const migrated = migrateVaultTree(tree);
    expect(migrated).toHaveLength(2);
    expect(groups(migrated[0])).toHaveLength(2);
    expect(migrated.every(validDock)).toBe(true);
    expect(migrated.flatMap(panels).sort()).toEqual([
      'terminal:a',
      'terminal:b',
      'terminal:extra',
    ]);
  });
  it('prunes a closed tab and keeps the remaining selection valid', () => {
    const tabs = useVaultTabs.getState();
    const a = tabs.open('terminal:a');
    tabs.open('terminal:b');
    useDockStore.setState({ layouts: { [a]: group(['terminal:a']) } });
    tabs.prune();
    expect(useVaultTabs.getState().scopes).toEqual([a]);
    expect(useVaultTabs.getState().active).toBe(a);
  });
});
