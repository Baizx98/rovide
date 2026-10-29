export type Edge = 'center' | 'left' | 'right' | 'top' | 'bottom';
export type DockNode = DockGroup | DockSplit;
export interface DockGroup {
  type: 'group';
  id: string;
  tabs: string[];
  active: string;
}
export interface DockSplit {
  type: 'split';
  id: string;
  axis: 'horizontal' | 'vertical';
  ratio: number;
  first: DockNode;
  second: DockNode;
}
export const group = (tabs: string[], active = tabs[0]): DockGroup => ({
  type: 'group',
  id: crypto.randomUUID(),
  tabs,
  active,
});
export function defaultDock(): DockNode {
  return {
    type: 'split',
    id: crypto.randomUUID(),
    axis: 'horizontal',
    ratio: 0.76,
    first: group(['chat']),
    second: group(['files']),
  };
}
// Conversation selection belongs to the project, not to the docking tree.
export function singleWorkspaceChat(tree: DockNode): DockNode {
  const chats = groups(tree)
    .flatMap((g) => g.tabs)
    .filter((t) => t === 'chat' || t.startsWith('chat:'));
  if (chats.length === 1 && chats[0] === 'chat') return tree;
  let placed = false;
  const walk = (node: DockNode): DockNode | null => {
    if (node.type === 'group') {
      const tabs: string[] = [];
      for (const panel of node.tabs) {
        if (panel === 'chat' || panel.startsWith('chat:')) {
          if (!placed) {
            tabs.push('chat');
            placed = true;
          }
        } else tabs.push(panel);
      }
      return tabs.length
        ? {
            ...node,
            tabs,
            active: tabs.includes(node.active) ? node.active : tabs[0],
          }
        : null;
    }
    const first = walk(node.first),
      second = walk(node.second);
    return first && second ? { ...node, first, second } : (first ?? second);
  };
  const normalized = walk(tree) ?? group(['chat']);
  return placed
    ? normalized
    : movePanel(normalized, 'chat', groups(normalized)[0].id, 'center');
}
export function groups(tree: DockNode): DockGroup[] {
  return tree.type === 'group'
    ? [tree]
    : [...groups(tree.first), ...groups(tree.second)];
}
export function terminalSpan(tree: DockNode, wide: boolean): DockNode {
  const pick = (node: DockNode, terminal: boolean): DockNode | null => {
    if (node.type === 'group') {
      const tabs = node.tabs.filter(
        (t) => (t === 'terminal' || t.startsWith('terminal:')) === terminal,
      );
      return tabs.length
        ? {
            ...node,
            id: terminal ? crypto.randomUUID() : node.id,
            tabs,
            active: tabs.includes(node.active) ? node.active : tabs[0],
          }
        : null;
    }
    const first = pick(node.first, terminal),
      second = pick(node.second, terminal);
    return first && second
      ? { ...node, id: crypto.randomUUID(), first, second }
      : (first ?? second);
  };
  const content = pick(tree, false),
    terminals = pick(tree, true);
  if (!content || !terminals) return tree;
  const split = (first: DockNode, second: DockNode): DockNode => ({
    type: 'split',
    id: crypto.randomUUID(),
    axis: 'vertical',
    ratio: 0.7,
    first,
    second,
  });
  if (wide) return split(content, terminals);
  const target = panelGroup(content, 'chat') ?? groups(content)[0];
  return mapGroup(content, target.id, (g) => split(g, terminals));
}
export function findGroup(tree: DockNode, id: string): DockGroup | undefined {
  return groups(tree).find((g) => g.id === id);
}
export function panelGroup(
  tree: DockNode,
  panel: string,
): DockGroup | undefined {
  return groups(tree).find((g) => g.tabs.includes(panel));
}
export function mapGroup(
  tree: DockNode,
  id: string,
  change: (g: DockGroup) => DockNode,
): DockNode {
  return tree.type === 'group'
    ? tree.id === id
      ? change(tree)
      : tree
    : {
        ...tree,
        first: mapGroup(tree.first, id, change),
        second: mapGroup(tree.second, id, change),
      };
}
export function removePanel(tree: DockNode, panel: string): DockNode | null {
  if (tree.type === 'group') {
    const tabs = tree.tabs.filter((t) => t !== panel);
    return tabs.length
      ? {
          ...tree,
          tabs,
          active: tabs.includes(tree.active) ? tree.active : tabs[0],
        }
      : null;
  }
  const first = removePanel(tree.first, panel),
    second = removePanel(tree.second, panel);
  return first && second ? { ...tree, first, second } : (first ?? second);
}
export function movePanel(
  tree: DockNode,
  panel: string,
  target: string,
  edge: Edge,
): DockNode {
  const destination = findGroup(tree, target);
  if (!destination) return tree;
  const source = panelGroup(tree, panel);
  if (source?.id === target && (edge === 'center' || source.tabs.length === 1))
    return mapGroup(tree, target, (g) => ({ ...g, active: panel }));
  const pruned = removePanel(tree, panel);
  if (!pruned) return tree;
  return mapGroup(pruned, target, (g) => {
    if (edge === 'center')
      return { ...g, tabs: [...g.tabs, panel], active: panel };
    const added = group([panel]);
    const before = edge === 'left' || edge === 'top';
    return {
      type: 'split',
      id: crypto.randomUUID(),
      axis: edge === 'left' || edge === 'right' ? 'horizontal' : 'vertical',
      ratio: edge === 'bottom' ? 0.72 : 0.5,
      first: before ? added : g,
      second: before ? g : added,
    };
  });
}
export function setRatio(tree: DockNode, id: string, ratio: number): DockNode {
  return tree.type === 'group'
    ? tree
    : tree.id === id
      ? { ...tree, ratio: Math.min(0.85, Math.max(0.15, ratio)) }
      : {
          ...tree,
          first: setRatio(tree.first, id, ratio),
          second: setRatio(tree.second, id, ratio),
        };
}
export function validDock(value: unknown): value is DockNode {
  const ids = new Set<string>(),
    panels = new Set<string>();
  let count = 0;
  const walk = (v: unknown, depth: number): boolean => {
    if (!v || typeof v !== 'object' || depth > 10 || ++count > 47) return false;
    const n = v as DockNode;
    if (typeof n.id !== 'string' || ids.has(n.id)) return false;
    ids.add(n.id);
    if (n.type === 'group') {
      if (
        !Array.isArray(n.tabs) ||
        !n.tabs.length ||
        typeof n.active !== 'string' ||
        !n.tabs.includes(n.active)
      )
        return false;
      for (const p of n.tabs) {
        if (typeof p !== 'string' || p.length > 4096 || panels.has(p))
          return false;
        panels.add(p);
      }
      return panels.size <= 24;
    }
    return (
      n.type === 'split' &&
      ['horizontal', 'vertical'].includes(n.axis) &&
      typeof n.ratio === 'number' &&
      Number.isFinite(n.ratio) &&
      n.ratio >= 0.15 &&
      n.ratio <= 0.85 &&
      walk(n.first, depth + 1) &&
      walk(n.second, depth + 1)
    );
  };
  return walk(value, 0);
}
