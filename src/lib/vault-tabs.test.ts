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
import {
  boardName,
  useVaultTabs,
  panels,
  migrateVaultTree,
  dragNeighbor,
} from './vault-tabs';
import { useDockStore } from './dock-store';
import { dockEdge } from './dock-drag';
import { group, groups, movePanel, validDock } from './dock';
beforeEach(() => {
  useVaultTabs.setState({ scopes: [], active: undefined, initialized: false });
  useDockStore.setState({ layouts: {} });
});
describe('Vault top level tabs', () => {
  it('reorders top tabs without altering their layouts or active selection', () => {
    const tabs = useVaultTabs.getState();
    const a = tabs.open('terminal:a');
    const b = tabs.open('picker:new');
    const c = tabs.open('terminal:c');
    const layouts = useDockStore.getState().layouts;
    tabs.reorder(c, a);
    expect(useVaultTabs.getState().scopes).toEqual([c, a, b]);
    expect(useVaultTabs.getState().active).toBe(c);
    expect(useDockStore.getState().layouts).toBe(layouts);
  });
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

it('reveals previous terminal when dragging last tab, and next when dragging first', () => {
  const t = useVaultTabs.getState();
  const a = t.open('terminal:a'),
    b = t.open('terminal:b'),
    c = t.open('terminal:c');
  const { scopes } = useVaultTabs.getState(),
    { layouts } = useDockStore.getState();
  expect(dragNeighbor(scopes, c, layouts)).toBe(b);
  expect(dragNeighbor(scopes, a, layouts)).toBe(b);
  expect(dragNeighbor(scopes, b, layouts)).toBe(a);
  const target = dragNeighbor(scopes, c, layouts)!;
  t.merge(c, 'terminal:c', target, groups(layouts[target])[0].id, 'right');
  expect(groups(useDockStore.getState().layouts[target])).toHaveLength(2);
  expect(useVaultTabs.getState().active).toBe(target);
});
it('does not choose a New picker as a terminal split target', () => {
  const t = useVaultTabs.getState();
  const a = t.open('terminal:a');
  t.open('picker:new');
  const c = t.open('terminal:c');
  expect(
    dragNeighbor(
      useVaultTabs.getState().scopes,
      c,
      useDockStore.getState().layouts,
    ),
  ).toBe(a);
  expect(dragNeighbor([a], a, useDockStore.getState().layouts)).toBeUndefined();
});

it('removes orphan terminal tabs while retaining New pickers and real sessions', () => {
  const t = useVaultTabs.getState();
  t.open('terminal:missing');
  const real = t.open('terminal:real'),
    picker = t.open('picker:new');
  t.prune(new Set(['real']));
  expect(useVaultTabs.getState().scopes).toEqual([real, picker]);
});

describe('Board names', () => {
  it('uses spreadsheet-style letters after Z', () => {
    expect([0, 1, 25, 26, 27, 51, 52].map(boardName)).toEqual([
      'Board A',
      'Board B',
      'Board Z',
      'Board AA',
      'Board AB',
      'Board AZ',
      'Board BA',
    ]);
  });
});

it('rearranges an existing split and returns a pane to its own tab without changing terminal IDs', () => {
  const tabs = useVaultTabs.getState(),
    a = tabs.open('terminal:a'),
    b = tabs.open('terminal:b');
  tabs.merge(
    b,
    'terminal:b',
    a,
    groups(useDockStore.getState().layouts[a])[0].id,
    'right',
  );
  let tree = useDockStore.getState().layouts[a];
  tabs.merge(
    a,
    'terminal:b',
    a,
    groups(tree).find((g) => g.active === 'terminal:a')!.id,
    'top',
  );
  tree = useDockStore.getState().layouts[a];
  expect(validDock(tree)).toBe(true);
  expect(tree.type === 'split' && tree.axis).toBe('vertical');
  expect(panels(tree).sort()).toEqual(['terminal:a', 'terminal:b']);
  tabs.restore(a, 'terminal:b');
  expect(useVaultTabs.getState().scopes).toHaveLength(2);
  expect(panels(useDockStore.getState().layouts[a])).toEqual(['terminal:a']);
});

it('preserves both tabs if a split target disappears before the drop', () => {
  const tabs = useVaultTabs.getState();
  const source = tabs.open('terminal:source');
  const target = tabs.open('terminal:target');
  const before = useDockStore.getState().layouts;
  expect(
    tabs.merge(source, 'terminal:source', target, 'removed-group', 'bottom'),
  ).toBe(false);
  expect(useDockStore.getState().layouts).toBe(before);
  expect(useVaultTabs.getState().scopes).toEqual([source, target]);
});

it('uses the nearest eligible edge for drops near a corner', () => {
  const rect = { left: 0, top: 0, width: 1000, height: 600 };
  expect(dockEdge(rect, 70, 585)).toBe('bottom');
  expect(dockEdge(rect, 970, 80)).toBe('right');
  expect(dockEdge(rect, 500, 300)).toBe('center');
});
