import { create } from 'zustand';
import type { Edge } from './dock';
export function dockEdge(
  rect: { left: number; top: number; width: number; height: number },
  x: number,
  y: number,
): Edge {
  const dx = (x - rect.left) / rect.width,
    dy = (y - rect.top) / rect.height;
  const side = Math.min(dx, 1 - dx);
  const end = Math.min(dy, 1 - dy);
  if (end < 0.22 && (side >= 0.19 || end < side))
    return dy < 0.5 ? 'top' : 'bottom';
  if (side < 0.19) return dx < 0.5 ? 'left' : 'right';
  return 'center';
}
export const useDockDrag = create<{
  drag?: { scope: string; panel: string; target: string; edge: Edge };
}>(() => ({}));
