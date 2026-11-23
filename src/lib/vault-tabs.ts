import { appStorage } from './app-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import {
  group,
  groups,
  removePanel,
  movePanel,
  findGroup,
  validDock,
  type DockNode,
  type Edge,
} from './dock';
import { useDockStore } from './dock-store';
import { moveItem } from './utils';
export const panels = (tree?: DockNode) =>
  tree
    ? groups(tree)
        .flatMap((g) => g.tabs)
        .filter(
          (p) =>
            p.startsWith('terminal:') ||
            p.startsWith('picker:') ||
            p.startsWith('editor:'),
        )
    : [];
export function dragNeighbor(
  scopes: string[],
  source: string,
  layouts: Record<string, DockNode>,
) {
  if (scopes.length < 2) return undefined;
  const index = scopes.indexOf(source);
  return [...scopes.slice(0, index).reverse(), ...scopes.slice(index + 1)].find(
    (id) => panels(layouts[id]).some((p) => p.startsWith('terminal:')),
  );
}
export function migrateVaultTree(tree: DockNode): DockNode[] {
  if (tree.type === 'group') return panels(tree).map((p) => group([p]));
  let split: DockNode | null = tree;
  const extras: string[] = [];
  for (const g of groups(tree))
    for (const p of g.tabs)
      if (p !== g.active) {
        extras.push(p);
        split = split && removePanel(split, p);
      }
  return [...(split ? [split] : []), ...extras.map((p) => group([p]))];
}
export const useVaultTabs = create<{
  scopes: string[];
  active?: string;
  initialized: boolean;
  open: (panel: string) => string;
  activate: (scope: string) => void;
  reorder: (source: string, target: string) => void;
  prune: (validTerminalIds?: Set<string>) => void;
  restore: (scope: string, panel: string) => void;
  merge: (
    source: string,
    panel: string,
    target: string,
    groupId: string,
    edge: Edge,
  ) => boolean;
  initialize: (legacy?: DockNode) => void;
}>()(
  persist(
    (set, get) => ({
      scopes: [],
      initialized: false,
      open: (panel) => {
        const scope = `vault-tab:${crypto.randomUUID()}`;
        useDockStore.setState((s) => ({
          layouts: { ...s.layouts, [scope]: group([panel]) },
        }));
        set((s) => ({ scopes: [...s.scopes, scope], active: scope }));
        return scope;
      },
      activate: (active) => set({ active }),
      reorder: (source, target) =>
        set((s) => ({
          scopes: moveItem(
            s.scopes,
            s.scopes.indexOf(source),
            s.scopes.indexOf(target),
          ),
        })),
      prune: (validTerminalIds) => {
        if (validTerminalIds)
          useDockStore.setState((s) => {
            const layouts = { ...s.layouts };
            let changed = false;
            for (const scope of get().scopes) {
              let tree = layouts[scope];
              if (!tree) continue;
              for (const panel of panels(tree))
                if (
                  panel.startsWith('terminal:') &&
                  !validTerminalIds.has(panel.slice(9))
                ) {
                  const next = removePanel(tree, panel);
                  changed = true;
                  if (next) tree = next;
                  else {
                    delete layouts[scope];
                    break;
                  }
                }
              if (layouts[scope]) layouts[scope] = tree;
            }
            return changed ? { layouts } : s;
          });
        set((s) => {
          const scopes = s.scopes.filter(
            (id) => panels(useDockStore.getState().layouts[id]).length,
          );
          return {
            scopes,
            active: scopes.includes(s.active ?? '') ? s.active : scopes.at(-1),
          };
        });
      },
      restore: (scope, panel) => {
        const tree = useDockStore.getState().layouts[scope];
        if (!tree || panels(tree).length < 2) return;
        const next = removePanel(tree, panel);
        useDockStore.setState((s) => ({
          layouts: { ...s.layouts, ...(next ? { [scope]: next } : {}) },
        }));
        get().open(panel);
        get().prune();
      },
      merge: (source, panel, target, groupId, edge) => {
        if (source === target) {
          useDockStore.getState().move(target, panel, groupId, edge);
          return panels(useDockStore.getState().layouts[target]).includes(
            panel,
          );
        }
        const layouts = { ...useDockStore.getState().layouts };
        const src = layouts[source],
          dst = layouts[target];
        if (
          !src ||
          !dst ||
          !findGroup(dst, groupId) ||
          !panels(src).includes(panel)
        )
          return false;
        const merged = movePanel(
          dst,
          panel,
          groupId,
          edge === 'center' ? 'right' : edge,
        );
        if (!validDock(merged) || !panels(merged).includes(panel)) return false;
        const next = removePanel(src, panel);
        if (next) layouts[source] = next;
        else delete layouts[source];
        layouts[target] = merged;
        useDockStore.setState({ layouts });
        set({ active: target });
        get().prune();
        return true;
      },
      initialize: (legacy) => {
        if (get().initialized) return;
        const trees = legacy ? migrateVaultTree(legacy) : [];
        const scopes = trees.map(() => `vault-tab:${crypto.randomUUID()}`);
        useDockStore.setState((s) => ({
          layouts: {
            ...s.layouts,
            ...Object.fromEntries(scopes.map((id, i) => [id, trees[i]])),
          },
        }));
        set({ scopes, active: scopes[0], initialized: true });
      },
    }),
    {
      name: 'rovide:vault-tabs',
      storage: createJSONStorage(() => appStorage),
      partialize: ({ scopes, active, initialized }) => ({
        scopes,
        active,
        initialized,
      }),
    },
  ),
);

export function boardName(index: number) {
  let n = Math.max(0, index) + 1,
    label = '';
  while (n > 0) {
    n--;
    label = String.fromCharCode(65 + (n % 26)) + label;
    n = Math.floor(n / 26);
  }
  return 'Board ' + label;
}
