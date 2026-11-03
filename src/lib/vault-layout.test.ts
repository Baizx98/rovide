import { describe, expect, it, vi } from 'vitest';
vi.hoisted(() => {
  const data = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key),
    },
  });
});
import {
  defaultDock,
  group,
  groups,
  movePanel,
  panelGroup,
  terminalSpan,
  validDock,
} from './dock';
import {
  presetCount,
  terminalPreset,
  type TerminalPreset,
} from './vault-layout';
import { useVaultData } from './ui-store';
describe('terminal layout and vault records', () => {
  it.each([
    'single',
    'horizontal',
    'vertical',
    'columns',
    'grid',
  ] as TerminalPreset[])(
    'arranges %s using unique existing terminal identities',
    (preset) => {
      const tree = terminalPreset(['a', 'b', 'c', 'd'], preset);
      expect(validDock(tree)).toBe(true);
      expect(groups(tree).flatMap((g) => g.tabs)).toEqual(
        ['a', 'b', 'c', 'd']
          .slice(0, presetCount(preset))
          .map((id) => `terminal:${id}`),
      );
    },
  );
  it('switches terminal span without losing any file or terminal identity', () => {
    let tree = defaultDock();
    tree = movePanel(
      tree,
      'terminal:running',
      panelGroup(tree, 'chat')!.id,
      'bottom',
    );
    const narrow = terminalSpan(tree, false);
    expect(validDock(narrow)).toBe(true);
    expect(narrow.type === 'split' && narrow.axis).toBe('horizontal');
    const wide = terminalSpan(narrow, true);
    expect(wide.type === 'split' && wide.axis).toBe('vertical');
    expect(validDock(wide)).toBe(true);
    expect(
      groups(wide)
        .flatMap((g) => g.tabs)
        .sort(),
    ).toEqual(['chat', 'files', 'terminal:running']);
  });
  it('separates a formerly merged chat/terminal group with no duplicate node IDs', () => {
    const tree = group(['chat', 'terminal:one', 'file:readme']);
    expect(validDock(terminalSpan(tree, false))).toBe(true);
    expect(validDock(terminalSpan(tree, true))).toBe(true);
  });
  it('persists snippets and records actual bounded events independently of sessions', () => {
    useVaultData.setState({ snippets: [], logs: [] });
    const data = useVaultData.getState();
    data.save({ id: 'cmd', name: 'List', command: 'ls' });
    data.save({
      id: 'cmd',
      name: 'List files',
      command: 'ls -la',
      package: 'Inspect',
      description: 'List directory',
    });
    expect(useVaultData.getState().snippets).toHaveLength(1);
    expect(
      JSON.parse(localStorage.getItem('rovide:vault-data')!).state.snippets[0]
        .command,
    ).toBe('ls -la');
    expect(useVaultData.getState().snippets[0].package).toBe('Inspect');
    data.save({ id: 'keep', name: 'Keep', command: 'pwd' });
    data.removeSnippet('cmd');
    expect(useVaultData.getState().snippets.map((s) => s.id)).toEqual(['keep']);
    for (let i = 0; i < 1002; i++)
      data.log({ category: 'sftp', target: 'test-host', event: `test ${i}` });
    expect(useVaultData.getState().logs).toHaveLength(1000);
    expect(useVaultData.getState().logs[0].event).toBe('test 1001');
  });
});
