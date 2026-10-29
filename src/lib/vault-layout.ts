import { group, type DockNode } from './dock';
export type TerminalPreset =
  'single' | 'horizontal' | 'vertical' | 'columns' | 'grid';
export const presetCount = (preset: TerminalPreset) =>
  preset === 'grid'
    ? 4
    : preset === 'columns'
      ? 3
      : preset === 'single'
        ? 1
        : 2;
export function terminalPreset(
  ids: string[],
  preset: TerminalPreset,
): DockNode {
  const panels = ids.slice(0, presetCount(preset));
  if (!panels.length) return group(['vault:empty']);
  const split = (
    a: DockNode,
    b: DockNode,
    axis: 'horizontal' | 'vertical',
    ratio = 0.5,
  ): DockNode => ({
    type: 'split',
    id: crypto.randomUUID(),
    axis,
    ratio,
    first: a,
    second: b,
  });
  const nodes = panels.map((id) => group([`terminal:${id}`]));
  if (nodes.length === 1) return nodes[0];
  if (preset === 'grid' && nodes.length === 4)
    return split(
      split(nodes[0], nodes[1], 'horizontal'),
      split(nodes[2], nodes[3], 'horizontal'),
      'vertical',
    );
  if (nodes.length === 3)
    return split(
      nodes[0],
      split(nodes[1], nodes[2], 'horizontal'),
      'horizontal',
      1 / 3,
    );
  return split(
    nodes[0],
    nodes[1],
    preset === 'vertical' ? 'vertical' : 'horizontal',
  );
}
