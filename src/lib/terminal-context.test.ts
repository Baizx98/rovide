import { describe, expect, it } from 'vitest';
import { rankedHosts, terminalDirectory } from './terminal-context';
import { dockEdge } from './dock-drag';
import {
  group,
  groups,
  movePanel,
  panelGroup,
  removePanel,
  validDock,
} from './dock';
describe('Vault terminal navigation', () => {
  it('accepts local drive paths from PowerShell without inheriting network or malformed paths', () => {
    expect(terminalDirectory('file:///C:/work/%E4%B8%AD%20%23', true)).toBe(
      'C:\\work\\中 #',
    );
    for (const uri of [
      'file://host/C:/work',
      'file:///tmp',
      'file:///C:/work%0Dexit',
    ])
      expect(terminalDirectory(uri, true)).toBeUndefined();
  });
  it('maps pointer positions to four split regions and the merge center', () => {
    const rect = { left: 100, top: 50, width: 800, height: 600 };
    expect(dockEdge(rect, 110, 350)).toBe('left');
    expect(dockEdge(rect, 890, 350)).toBe('right');
    expect(dockEdge(rect, 500, 60)).toBe('top');
    expect(dockEdge(rect, 500, 640)).toBe('bottom');
    expect(dockEdge(rect, 500, 350)).toBe('center');
  });
  it('removes a legacy empty placeholder while preserving a newly opened SSH tab', () => {
    const tree = group(['vault:empty', 'terminal:new'], 'terminal:new');
    const migrated = removePanel(tree, 'vault:empty')!;
    expect(validDock(migrated)).toBe(true);
    expect(groups(migrated)[0].tabs).toEqual(['terminal:new']);
    expect(groups(migrated)[0].active).toBe('terminal:new');
  });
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
