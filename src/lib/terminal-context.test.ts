import { describe, expect, it } from 'vitest';
import { rankedHosts, terminalDirectory } from './terminal-context';
import {
  group,
  groups,
  movePanel,
  panelGroup,
  removePanel,
  validDock,
} from './dock';
describe('Vault terminal navigation', () => {
  it('decodes shell cwd metadata without accepting commands or control characters', () => {
    expect(terminalDirectory('file://localhost/home/a%20b/%23code%3F')).toBe(
      '/home/a b/#code?',
    );
    for (const value of [
      'https://host/tmp',
      '/tmp',
      'file://host/%00',
      'file://host/%0aexit',
      'file://host/%zz',
    ])
      expect(terminalDirectory(value)).toBeUndefined();
  });
  it('ranks hosts by actual usage without mutating the inventory', () => {
    const hosts = [
      { id: 'a', name: 'A' },
      { id: 'b', name: 'B' },
      { id: 'c', name: 'C' },
    ];
    expect(
      rankedHosts(hosts, {
        b: { count: 3, last: 5 },
        c: { count: 3, last: 7 },
      }).map((h) => h.id),
    ).toEqual(['c', 'b', 'a']);
    expect(hosts.map((h) => h.id)).toEqual(['a', 'b', 'c']);
  });
  it('replaces a connection picker in its target group without losing other PTYs', () => {
    let tree = group(['terminal:old', 'picker:new']);
    const next = movePanel(tree, 'terminal:new', tree.id, 'center');
    const result = removePanel(next, 'picker:new')!;
    expect(validDock(result)).toBe(true);
    expect(groups(result)[0].tabs).toEqual(['terminal:old', 'terminal:new']);
    expect(groups(result)[0].active).toBe('terminal:new');
  });
  it('dragging a terminal to all four edges creates independent splits and can merge back', () => {
    for (const edge of ['left', 'right', 'top', 'bottom'] as const) {
      let tree = group(['terminal:a', 'terminal:b', 'terminal:c']);
      const split = movePanel(tree, 'terminal:b', tree.id, edge);
      expect(validDock(split)).toBe(true);
      expect(groups(split)).toHaveLength(2);
      const merged = movePanel(
        split,
        'terminal:b',
        panelGroup(split, 'terminal:a')!.id,
        'center',
      );
      expect(validDock(merged)).toBe(true);
      expect(groups(merged)).toHaveLength(1);
      expect(new Set(groups(merged)[0].tabs).size).toBe(3);
    }
  });
});
