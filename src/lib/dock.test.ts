import { describe, expect, it, vi } from 'vitest';
import { useDockStore } from './dock-store';
vi.hoisted(() => {
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
  });
});
import {
  defaultDock,
  group,
  groups,
  movePanel,
  panelGroup,
  removePanel,
  setRatio,
  validDock,
} from './dock';

describe('panel docking', () => {
  it('restores the explorer on the right and keeps project layouts independent', () => {
    const dock = useDockStore.getState();
    dock.reset('first');
    dock.reset('second');
    const second = useDockStore.getState().layouts.second;
    dock.close('first', 'files');
    dock.open('first', 'files', 'right');
    const first = useDockStore.getState().layouts.first;
    expect(first.type === 'split' && first.axis).toBe('horizontal');
    expect(panelGroup(first, 'chat')!.id).not.toBe(
      panelGroup(first, 'files')!.id,
    );
    expect(useDockStore.getState().layouts.second).toBe(second);
  });
  it('moves nested panels across arbitrary splits without duplicating them', () => {
    let tree = defaultDock();
    tree = movePanel(
      tree,
      'terminal:1',
      panelGroup(tree, 'chat')!.id,
      'bottom',
    );
    tree = movePanel(
      tree,
      'file:readme',
      panelGroup(tree, 'chat')!.id,
      'right',
    );
    tree = movePanel(tree, 'chat:second', panelGroup(tree, 'files')!.id, 'top');
    tree = movePanel(
      tree,
      'terminal:1',
      panelGroup(tree, 'file:readme')!.id,
      'center',
    );
    expect(validDock(tree)).toBe(true);
    expect(
      groups(tree)
        .flatMap((g) => g.tabs)
        .sort(),
    ).toEqual(['chat', 'chat:second', 'file:readme', 'files', 'terminal:1']);
    expect(panelGroup(tree, 'terminal:1')!.id).toBe(
      panelGroup(tree, 'file:readme')!.id,
    );
  });
  it('collapses empty splits and preserves the active tab', () => {
    const tree = defaultDock();
    const remaining = removePanel(tree, 'files')!;
    expect(remaining.type).toBe('group');
    expect(validDock(remaining)).toBe(true);
    expect(removePanel(remaining, 'chat')).toBeNull();
  });
  it('can split a group but cannot split its only tab against itself', () => {
    let tree = group(['chat', 'files']);
    const split = movePanel(tree, 'files', tree.id, 'right');
    expect(groups(split)).toHaveLength(2);
    const vertical = movePanel(
      group(['terminal:a', 'terminal:b']),
      'terminal:b',
      'missing',
      'bottom',
    );
    const original = group(['terminal:a', 'terminal:b']);
    const equal = movePanel(original, 'terminal:b', original.id, 'bottom');
    expect(equal.type === 'split' && equal.ratio).toBe(0.5);
    expect(validDock(vertical)).toBe(true);
    tree = group(['chat']);
    expect(movePanel(tree, 'chat', tree.id, 'bottom')).toEqual(tree);
  });
  it('rejects corrupt persisted layouts and clamps separator sizes', () => {
    const tree = defaultDock();
    expect(validDock({ ...group(['chat']), active: 'missing' })).toBe(false);
    expect(validDock(group(['chat', 'chat']))).toBe(false);
    expect(validDock({ ...tree, ratio: NaN })).toBe(false);
    const resized = setRatio(tree, tree.id, 100);
    expect(resized.type === 'split' && resized.ratio).toBe(0.85);
    expect(validDock(resized)).toBe(true);
  });
});
