import { appStorage } from './app-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import {
  defaultDock,
  findGroup,
  group,
  groups,
  mapGroup,
  movePanel,
  panelGroup,
  removePanel,
  setRatio,
  validDock,
  singleWorkspaceChat,
  terminalSpan,
  type DockNode,
  type Edge,
} from './dock';
import { usePreferences } from './ui-store';
interface DockState {
  layouts: Record<string, DockNode>;
  ensure: (scope: string) => void;
  reset: (scope: string) => void;
  activate: (scope: string, groupId: string, panel: string) => void;
  open: (
    scope: string,
    panel: string,
    location?: 'main' | 'bottom' | 'right',
  ) => void;
  move: (scope: string, panel: string, target: string, edge: Edge) => void;
  close: (scope: string, panel: string) => void;
  resize: (scope: string, id: string, ratio: number) => void;
  workspaceChat: (scope: string, focus?: boolean) => void;
  terminalSpan: (scope: string, wide: boolean) => void;
}
export const useDockStore = create<DockState>()(
  persist(
    (set, get) => ({
      layouts: {},
      terminalSpan: (scope, wide) =>
        set((s) =>
          s.layouts[scope]
            ? {
                layouts: {
                  ...s.layouts,
                  [scope]: terminalSpan(s.layouts[scope], wide),
                },
              }
            : {},
        ),
      workspaceChat: (scope, focus = false) => {
        get().ensure(scope);
        set((s) => {
          const tree = s.layouts[scope];
          let next = singleWorkspaceChat(tree);
          const chat = panelGroup(next, 'chat')!;
          if (focus && chat.active !== 'chat')
            next = mapGroup(next, chat.id, (g) => ({ ...g, active: 'chat' }));
          return next === tree
            ? {}
            : { layouts: { ...s.layouts, [scope]: next } };
        });
      },
      ensure: (scope) => {
        if (!get().layouts[scope])
          set((s) => ({ layouts: { ...s.layouts, [scope]: defaultDock() } }));
      },
      reset: (scope) =>
        set((s) => ({ layouts: { ...s.layouts, [scope]: defaultDock() } })),
      activate: (scope, id, panel) =>
        set((s) => {
          const tree = s.layouts[scope];
          return tree
            ? {
                layouts: {
                  ...s.layouts,
                  [scope]: mapGroup(tree, id, (g) =>
                    g.tabs.includes(panel) ? { ...g, active: panel } : g,
                  ),
                },
              }
            : {};
        }),
      open: (scope, panel, location = 'main') => {
        get().ensure(scope);
        set((s) => {
          let tree = s.layouts[scope];
          const current = panelGroup(tree, panel);
          if (current)
            return {
              layouts: {
                ...s.layouts,
                [scope]: mapGroup(tree, current.id, (g) => ({
                  ...g,
                  active: panel,
                })),
              },
            };
          if (location === 'bottom') {
            const terminal = groups(tree).find((g) =>
              g.tabs.some((t) => t.startsWith('terminal:')),
            );
            tree = terminal
              ? movePanel(tree, panel, terminal.id, 'center')
              : {
                  type: 'split',
                  id: crypto.randomUUID(),
                  axis: 'vertical',
                  ratio: 0.71,
                  first: tree,
                  second: group([panel]),
                };
            tree = terminalSpan(tree, usePreferences.getState().terminalWide);
          } else if (location === 'right' && !panelGroup(tree, 'files')) {
            tree = {
              type: 'split',
              id: crypto.randomUUID(),
              axis: 'horizontal',
              ratio: 0.76,
              first: tree,
              second: group([panel]),
            };
          } else {
            const target =
              location === 'right'
                ? (panelGroup(tree, 'files') ?? groups(tree).at(-1)!)
                : (groups(tree).find((g) =>
                    g.tabs.some((t) => t === 'chat' || t.startsWith('chat:')),
                  ) ?? groups(tree)[0]);
            tree = movePanel(tree, panel, target.id, 'center');
          }
          return { layouts: { ...s.layouts, [scope]: tree } };
        });
      },
      move: (scope, panel, target, edge) =>
        set((s) => {
          const tree = s.layouts[scope];
          if (!tree || !findGroup(tree, target)) return {};
          const next = movePanel(tree, panel, target, edge);
          return validDock(next)
            ? { layouts: { ...s.layouts, [scope]: next } }
            : {};
        }),
      close: (scope, panel) =>
        set((s) => {
          const tree = s.layouts[scope];
          return tree
            ? {
                layouts: {
                  ...s.layouts,
                  [scope]: removePanel(tree, panel) ?? group(['chat']),
                },
              }
            : {};
        }),
      resize: (scope, id, ratio) =>
        set((s) => {
          const tree = s.layouts[scope];
          return tree
            ? { layouts: { ...s.layouts, [scope]: setRatio(tree, id, ratio) } }
            : {};
        }),
    }),
    {
      name: 'rovide:dock-layouts',
      version: 1,
      storage: createJSONStorage(() => appStorage),
      merge: (value, current) => {
        const layouts = (value as Partial<DockState>)?.layouts ?? {};
        return {
          ...current,
          layouts: Object.fromEntries(
            Object.entries(layouts).filter(([, v]) => validDock(v)),
          ),
        };
      },
      partialize: ({ layouts }) => ({ layouts }),
    },
  ),
);
