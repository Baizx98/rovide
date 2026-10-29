import { create } from 'zustand';
import type { Edge } from './dock';
export function dockEdge(
  rect: { left: number; top: number; width: number; height: number },
  x: number,
  y: number,
): Edge {
  const dx = (x - rect.left) / rect.width,
    dy = (y - rect.top) / rect.height;
  return dx < 0.19
    ? 'left'
    : dx > 0.81
      ? 'right'
      : dy < 0.22
        ? 'top'
        : dy > 0.78
          ? 'bottom'
          : 'center';
}
export const useDockDrag = create<{
  drag?: { scope: string; panel: string; target: string; edge: Edge };
}>(() => ({}));
