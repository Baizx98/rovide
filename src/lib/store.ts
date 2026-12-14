import { appStorage } from './app-storage';
import { VAULT_TERMINALS } from './terminal-surface';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import {
  createWorkspace,
  isWorkspace,
  migrateProject,
  type Workspace,
  type WorkspaceInput,
} from './workspace';

export type TabKind = 'agent' | 'terminal' | 'files' | 'monitor';
export interface WorkTab {
  persistentSession?: string;
  surface?: 'vault' | 'workbench';
  environmentKind?: 'ssh' | 'local' | 'wsl';
  distribution?: string;
  id: string;
  kind: TabKind;
  title: string;
  hostId?: string;
  directory?: string;
  conversationId?: string;
}
export interface Conversation {
  id: string;
  title: string;
  draft: string;
  createdAt: number;
}
export interface Pane {
  id: string;
  tabIds: string[];
  activeId: string | null;
}
export interface Layout {
  tabs: WorkTab[];
  panes: Pane[];
  direction: 'horizontal' | 'vertical';
  focusedPane: string;
}
export const GLOBAL = '__global';
export function initialLayout(): Layout {
  const id = crypto.randomUUID();
  return {
    tabs: [],
    panes: [{ id, tabIds: [], activeId: null }],
    direction: 'horizontal',
    focusedPane: id,
  };
}
export function validLayout(value: unknown): value is Layout {
  if (!value || typeof value !== 'object') return false;
  const l = value as Layout;
  if (
    !['horizontal', 'vertical'].includes(l.direction) ||
    !Array.isArray(l.tabs) ||
    l.tabs.length > 100 ||
    !Array.isArray(l.panes) ||
    !l.panes.length ||
    l.panes.length > 2
  )
    return false;
  if (
    !l.tabs.every(
      (t) =>
        t &&
        typeof t === 'object' &&
        typeof t.id === 'string' &&
        ['agent', 'terminal', 'files', 'monitor'].includes(t.kind) &&
        typeof t.title === 'string' &&
        (t.persistentSession === undefined ||
          typeof t.persistentSession === 'string') &&
        (t.hostId === undefined || typeof t.hostId === 'string') &&
        (t.directory === undefined || typeof t.directory === 'string') &&
        (t.conversationId === undefined ||
          typeof t.conversationId === 'string'),
    )
  )
    return false;
  if (new Set(l.tabs.map((t) => t.id)).size !== l.tabs.length) return false;
  if (
    !l.panes.every(
      (p) =>
        p &&
        typeof p === 'object' &&
        typeof p.id === 'string' &&
        Array.isArray(p.tabIds) &&
        new Set(p.tabIds).size === p.tabIds.length &&
        p.tabIds.every((id) => l.tabs.some((t) => t.id === id)) &&
        (p.activeId === null || p.tabIds.includes(p.activeId)),
    )
  )
    return false;
  return (
    new Set(l.panes.map((p) => p.id)).size === l.panes.length &&
    l.tabs.every(
      (t) => l.panes.filter((p) => p.tabIds.includes(t.id)).length === 1,
    ) &&
    l.panes.some((p) => p.id === l.focusedPane)
  );
}
interface State {
  workspaces: Workspace[];
  activeId: string | null;
  layouts: Record<string, Layout>;
  conversations: Record<string, Conversation[]>;
  currentConversations: Record<string, string | null>;
  newSessionDrafts: Record<string, string>;
  collapsedProjects: Record<string, boolean>;
  showNewConversation: (scope: string) => void;
  saveNewDraft: (scope: string, draft: string) => void;
  toggleProject: (id: string) => void;
  addWorkspace: (input: WorkspaceInput) => void;
  updateWorkspace: (id: string, input: WorkspaceInput) => void;
  selectWorkspace: (id: string | null) => void;
  removeWorkspace: (id: string) => void;
  ensureLayout: (scope: string) => void;
  openTab: (
    scope: string,
    kind: TabKind,
    props?: Partial<Omit<WorkTab, 'id' | 'kind'>>,
  ) => string;
  updateTab: (
    scope: string,
    id: string,
    props: Partial<Omit<WorkTab, 'id' | 'kind'>>,
  ) => void;
  activateTab: (scope: string, id: string) => void;
  closeTab: (scope: string, id: string) => void;
  splitTab: (scope: string, id: string, direction: Layout['direction']) => void;
  moveTab: (scope: string, id: string, paneId: string) => void;
  mergePanes: (scope: string) => void;
  focusPane: (scope: string, id: string) => void;
  openConversation: (scope: string, id: string) => void;
  saveDraft: (scope: string, id: string, draft: string) => void;
  removeConversation: (scope: string, id: string) => void;
}
function cleanPanes(panes: Pane[]): Pane[] {
  return panes.some((p) => p.tabIds.length)
    ? panes.filter((p) => p.tabIds.length)
    : [{ id: crypto.randomUUID(), tabIds: [], activeId: null }];
}
function isConversation(v: unknown): v is Conversation {
  if (!v || typeof v !== 'object') return false;
  const c = v as Conversation;
  return (
    typeof c.id === 'string' &&
    typeof c.title === 'string' &&
    typeof c.draft === 'string' &&
    typeof c.createdAt === 'number'
  );
}
function isOldDemo(w: Workspace) {
  return (
    (w.name === '界面验收 A' &&
      w.host === 'preview-a.invalid' &&
      w.directory === '/home/demo/project-a') ||
    (w.name === '界面验收 B' &&
      w.host === 'preview-b.invalid' &&
      w.directory === '/srv/project-b')
  );
}
export const useAppStore = create<State>()(
  persist(
    (set, get) => ({
      workspaces: [],
      activeId: null,
      layouts: {},
      conversations: {},
      currentConversations: {},
      newSessionDrafts: {},
      collapsedProjects: {},
      showNewConversation: (scope) =>
        set((s) =>
          scope === GLOBAL || s.workspaces.some((p) => p.id === scope)
            ? {
                activeId: scope === GLOBAL ? null : scope,
                currentConversations: {
                  ...s.currentConversations,
                  [scope]: null,
                },
                collapsedProjects: { ...s.collapsedProjects, [scope]: false },
              }
            : {},
        ),
      saveNewDraft: (scope, draft) =>
        set((s) => ({
          newSessionDrafts: {
            ...s.newSessionDrafts,
            [scope]: draft.slice(0, 65536),
          },
        })),
      toggleProject: (id) =>
        set((s) => ({
          collapsedProjects: {
            ...s.collapsedProjects,
            [id]: !s.collapsedProjects[id],
          },
        })),
      addWorkspace: (input) => {
        const workspace = createWorkspace(input);
        set((s) => ({
          workspaces: [...s.workspaces, workspace],
          activeId: workspace.id,
          currentConversations: {
            ...s.currentConversations,
            [workspace.id]: null,
          },
          collapsedProjects: { ...s.collapsedProjects, [workspace.id]: false },
          layouts: { ...s.layouts, [workspace.id]: initialLayout() },
        }));
      },
      updateWorkspace: (id, input) => {
        const updated = createWorkspace(input);
        set((s) => ({
          workspaces: s.workspaces.map((w) =>
            w.id === id ? { ...w, ...updated, id } : w,
          ),
        }));
      },
      selectWorkspace: (id) =>
        set((s) =>
          id === null || s.workspaces.some((w) => w.id === id)
            ? { activeId: id }
            : {},
        ),
      removeWorkspace: (id) =>
        set((s) => {
          const layouts = { ...s.layouts };
          const conversations = { ...s.conversations };
          // Removing a project detaches its terminal records; it never closes PTYs.
          const terminals =
            layouts[id]?.tabs.filter((t) => t.kind === 'terminal') ?? [];
          if (terminals.length) {
            const global = layouts[GLOBAL] ?? initialLayout();
            layouts[GLOBAL] = {
              ...global,
              tabs: [...global.tabs, ...terminals],
              panes: global.panes.map((p, i) =>
                i === 0
                  ? {
                      ...p,
                      tabIds: [...p.tabIds, ...terminals.map((t) => t.id)],
                      activeId: p.activeId ?? terminals[0].id,
                    }
                  : p,
              ),
            };
          }
          delete layouts[id];
          delete conversations[id];
          const currentConversations = { ...s.currentConversations };
          delete currentConversations[id];
          const newSessionDrafts = { ...s.newSessionDrafts };
          delete newSessionDrafts[id];
          const collapsedProjects = { ...s.collapsedProjects };
          delete collapsedProjects[id];
          const workspaces = s.workspaces.filter((w) => w.id !== id);
          return {
            workspaces,
            layouts,
            conversations,
            currentConversations,
            newSessionDrafts,
            collapsedProjects,
            activeId:
              s.activeId === id ? (workspaces[0]?.id ?? null) : s.activeId,
          };
        }),
      ensureLayout: (scope) => {
        if (!get().layouts[scope])
          set((s) => ({ layouts: { ...s.layouts, [scope]: initialLayout() } }));
      },
      openTab: (scope, kind, props = {}) => {
        get().ensureLayout(scope);
        const l = get().layouts[scope];
        const existing =
          kind === 'files' || kind === 'monitor'
            ? l.tabs.find((t) => t.kind === kind)
            : props.conversationId
              ? l.tabs.find((t) => t.conversationId === props.conversationId)
              : undefined;
        if (existing) {
          get().activateTab(scope, existing.id);
          return existing.id;
        }
        const tab: WorkTab = {
          id: crypto.randomUUID(),
          kind,
          title: {
            agent: '新对话',
            terminal: '终端',
            files: '文件',
            monitor: '监控',
          }[kind],
          ...props,
        };
        set((s) => {
          const l = s.layouts[scope];
          return {
            layouts: {
              ...s.layouts,
              [scope]: {
                ...l,
                tabs: [...l.tabs, tab],
                panes: l.panes.map((p) =>
                  p.id === l.focusedPane
                    ? { ...p, tabIds: [...p.tabIds, tab.id], activeId: tab.id }
                    : p,
                ),
              },
            },
          };
        });
        return tab.id;
      },
      updateTab: (scope, id, props) =>
        set((s) => {
          const l = s.layouts[scope];
          return l
            ? {
                layouts: {
                  ...s.layouts,
                  [scope]: {
                    ...l,
                    tabs: l.tabs.map((t) =>
                      t.id === id ? { ...t, ...props } : t,
                    ),
                  },
                },
              }
            : {};
        }),
      activateTab: (scope, id) =>
        set((s) => {
          const l = s.layouts[scope];
          const pane = l?.panes.find((p) => p.tabIds.includes(id));
          return pane
            ? {
                layouts: {
                  ...s.layouts,
                  [scope]: {
                    ...l,
                    focusedPane: pane.id,
                    panes: l.panes.map((p) =>
                      p.id === pane.id ? { ...p, activeId: id } : p,
                    ),
                  },
                },
              }
            : {};
        }),
      closeTab: (scope, id) =>
        set((s) => {
          const l = s.layouts[scope];
          if (!l) return {};
          const panes = cleanPanes(
            l.panes.map((p) => {
              const tabIds = p.tabIds.filter((t) => t !== id);
              return {
                ...p,
                tabIds,
                activeId: p.activeId === id ? (tabIds[0] ?? null) : p.activeId,
              };
            }),
          );
          return {
            layouts: {
              ...s.layouts,
              [scope]: {
                ...l,
                tabs: l.tabs.filter((t) => t.id !== id),
                panes,
                focusedPane: panes.some((p) => p.id === l.focusedPane)
                  ? l.focusedPane
                  : panes[0].id,
              },
            },
          };
        }),
      splitTab: (scope, id, direction) =>
        set((s) => {
          const l = s.layouts[scope];
          if (!l || !l.tabs.some((t) => t.id === id)) return {};
          if (l.panes.length === 2)
            return { layouts: { ...s.layouts, [scope]: { ...l, direction } } };
          if (l.tabs.length < 2) return {};
          const pane = l.panes[0];
          const rest = pane.tabIds.filter((t) => t !== id);
          const next = { id: crypto.randomUUID(), tabIds: [id], activeId: id };
          return {
            layouts: {
              ...s.layouts,
              [scope]: {
                ...l,
                direction,
                focusedPane: next.id,
                panes: [
                  {
                    ...pane,
                    tabIds: rest,
                    activeId: rest.includes(pane.activeId ?? '')
                      ? pane.activeId
                      : rest[0],
                  },
                  next,
                ],
              },
            },
          };
        }),
      moveTab: (scope, id, paneId) =>
        set((s) => {
          const l = s.layouts[scope];
          if (
            !l?.panes.some((p) => p.id === paneId) ||
            !l.tabs.some((t) => t.id === id)
          )
            return {};
          const panes = cleanPanes(
            l.panes.map((p) => {
              const tabIds = p.tabIds.filter((t) => t !== id);
              return p.id === paneId
                ? { ...p, tabIds: [...tabIds, id], activeId: id }
                : {
                    ...p,
                    tabIds,
                    activeId:
                      p.activeId === id ? (tabIds[0] ?? null) : p.activeId,
                  };
            }),
          );
          return {
            layouts: {
              ...s.layouts,
              [scope]: { ...l, panes, focusedPane: paneId },
            },
          };
        }),
      mergePanes: (scope) =>
        set((s) => {
          const l = s.layouts[scope];
          if (!l) return {};
          const p = l.panes.find((p) => p.id === l.focusedPane) ?? l.panes[0];
          return {
            layouts: {
              ...s.layouts,
              [scope]: {
                ...l,
                panes: [
                  {
                    ...p,
                    tabIds: l.panes.flatMap((p) => p.tabIds),
                    activeId: p.activeId ?? l.tabs[0]?.id ?? null,
                  },
                ],
                focusedPane: p.id,
              },
            },
          };
        }),
      focusPane: (scope, id) =>
        set((s) => {
          const l = s.layouts[scope];
          return l?.panes.some((p) => p.id === id)
            ? { layouts: { ...s.layouts, [scope]: { ...l, focusedPane: id } } }
            : {};
        }),
      openConversation: (scope, id) => {
        const c = get().conversations[scope]?.find((c) => c.id === id);
        if (
          c &&
          (scope === GLOBAL || get().workspaces.some((p) => p.id === scope))
        )
          set((s) => ({
            activeId: scope === GLOBAL ? null : scope,
            currentConversations: { ...s.currentConversations, [scope]: id },
            collapsedProjects: { ...s.collapsedProjects, [scope]: false },
          }));
      },
      saveDraft: (scope, id, draft) => {
        const title = draft.trim().split('\n')[0].slice(0, 26) || '新对话';
        set((s) => ({
          conversations: {
            ...s.conversations,
            [scope]: (s.conversations[scope] ?? []).map((c) =>
              c.id === id ? { ...c, draft, title } : c,
            ),
          },
          layouts: s.layouts[scope]
            ? {
                ...s.layouts,
                [scope]: {
                  ...s.layouts[scope],
                  tabs: s.layouts[scope].tabs.map((t) =>
                    t.conversationId === id ? { ...t, title } : t,
                  ),
                },
              }
            : s.layouts,
        }));
      },
      removeConversation: (scope, id) => {
        get()
          .layouts[scope]?.tabs.filter((t) => t.conversationId === id)
          .forEach((t) => get().closeTab(scope, t.id));
        set((s) => ({
          currentConversations:
            s.currentConversations[scope] === id
              ? { ...s.currentConversations, [scope]: null }
              : s.currentConversations,
          conversations: {
            ...s.conversations,
            [scope]: (s.conversations[scope] ?? []).filter((c) => c.id !== id),
          },
        }));
      },
    }),
    {
      name: 'rovide:config',
      version: 4,
      storage: createJSONStorage(() => appStorage),
      migrate: (value) => {
        const data = (value ?? {}) as Partial<State>;
        const workspaces = (
          Array.isArray(data.workspaces) ? data.workspaces : []
        )
          .filter((w) => isWorkspace(w) && !isOldDemo(w))
          .map(migrateProject);
        const scopes = new Set([
          GLOBAL,
          VAULT_TERMINALS,
          ...workspaces.map((w) => w.id),
        ]);
        const layouts: Record<string, Layout> = {};
        for (const [scope, l] of Object.entries(data.layouts ?? {})) {
          if (!scopes.has(scope) || !validLayout(l)) continue;
          const kept = l.tabs.filter((t) => t.kind !== 'agent');
          const ids = new Set(kept.map((t) => t.id));
          const panes = cleanPanes(
            l.panes.map((p) => {
              const tabIds = p.tabIds.filter((id) => ids.has(id));
              return {
                ...p,
                tabIds,
                activeId: tabIds.includes(p.activeId ?? '')
                  ? p.activeId
                  : (tabIds[0] ?? null),
              };
            }),
          );
          layouts[scope] = {
            ...l,
            tabs: kept,
            panes,
            focusedPane: panes[0].id,
          };
        }
        const currentConversations = { ...data.currentConversations };
        for (const [scope, l] of Object.entries(data.layouts ?? {})) {
          if (!validLayout(l) || Object.hasOwn(currentConversations, scope))
            continue;
          const active = l.panes.find((p) => p.id === l.focusedPane)?.activeId;
          const tab =
            l.tabs.find((t) => t.id === active && t.kind === 'agent') ??
            l.tabs.filter((t) => t.kind === 'agent').at(-1);
          if (tab?.conversationId)
            currentConversations[scope] = tab.conversationId;
        }
        return { ...data, workspaces, layouts, currentConversations };
      },
      merge: (persisted, current) => {
        const data = (persisted ?? {}) as Partial<State>;
        const workspaces = Array.isArray(data.workspaces)
          ? data.workspaces.filter(isWorkspace).map(migrateProject)
          : [];
        const validScope = (s: string) =>
          s === GLOBAL ||
          s === VAULT_TERMINALS ||
          workspaces.some((w) => w.id === s);
        const layouts = Object.fromEntries(
          Object.entries(data.layouts ?? {}).filter(
            ([s, l]) => validScope(s) && validLayout(l),
          ),
        );
        const conversations = Object.fromEntries(
          Object.entries(data.conversations ?? {})
            .filter(([s, c]) => validScope(s) && Array.isArray(c))
            .map(([s, c]) => [s, c.filter(isConversation)]),
        );
        return {
          ...current,
          workspaces,
          layouts,
          conversations,
          currentConversations: Object.fromEntries(
            [GLOBAL, ...workspaces.map((p) => p.id)].map((scope) => {
              const value = data.currentConversations?.[scope];
              return [
                scope,
                value === null
                  ? null
                  : conversations[scope]?.some((c) => c.id === value)
                    ? value!
                    : (conversations[scope]?.[0]?.id ?? null),
              ];
            }),
          ),
          newSessionDrafts: Object.fromEntries(
            Object.entries(data.newSessionDrafts ?? {})
              .filter(
                ([scope, v]) => validScope(scope) && typeof v === 'string',
              )
              .map(([scope, v]) => [scope, v.slice(0, 65536)]),
          ),
          collapsedProjects: Object.fromEntries(
            Object.entries(data.collapsedProjects ?? {}).filter(
              ([scope, v]) => validScope(scope) && typeof v === 'boolean',
            ),
          ),
          activeId:
            data.activeId === null
              ? null
              : workspaces.some((w) => w.id === data.activeId)
                ? data.activeId!
                : (workspaces[0]?.id ?? null),
        };
      },
      partialize: ({
        workspaces,
        activeId,
        layouts,
        conversations,
        currentConversations,
        newSessionDrafts,
        collapsedProjects,
      }) => ({
        workspaces,
        activeId,
        layouts,
        conversations,
        currentConversations,
        newSessionDrafts,
        collapsedProjects,
      }),
    },
  ),
);
