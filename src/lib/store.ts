import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import {
  createWorkspace,
  isWorkspace,
  type Workspace,
  type WorkspaceInput,
} from './workspace';

interface State {
  workspaces: Workspace[];
  activeId: string | null;
  agentVisible: boolean;
  terminalVisible: boolean;
  addWorkspace: (input: WorkspaceInput) => void;
  selectWorkspace: (id: string) => void;
  removeWorkspace: (id: string) => void;
  toggleAgent: () => void;
  toggleTerminal: () => void;
}

export const useAppStore = create<State>()(
  persist(
    (set) => ({
      workspaces: [],
      activeId: null,
      agentVisible: true,
      terminalVisible: true,
      addWorkspace: (input) => {
        const workspace = createWorkspace(input);
        set((s) => ({
          workspaces: [...s.workspaces, workspace],
          activeId: workspace.id,
        }));
      },
      selectWorkspace: (id) =>
        set((s) =>
          s.workspaces.some((w) => w.id === id) ? { activeId: id } : {},
        ),
      removeWorkspace: (id) =>
        set((s) => {
          const workspaces = s.workspaces.filter((w) => w.id !== id);
          return {
            workspaces,
            activeId:
              s.activeId === id ? (workspaces[0]?.id ?? null) : s.activeId,
          };
        }),
      toggleAgent: () => set((s) => ({ agentVisible: !s.agentVisible })),
      toggleTerminal: () =>
        set((s) => ({ terminalVisible: !s.terminalVisible })),
    }),
    {
      name: 'rovide:config',
      version: 1,
      storage: createJSONStorage(() => localStorage),
      merge: (persisted, current) => {
        const data = (persisted ?? {}) as Partial<State>;
        const workspaces = Array.isArray(data.workspaces)
          ? data.workspaces.filter(isWorkspace)
          : [];
        return {
          ...current,
          workspaces,
          activeId: workspaces.some((w) => w.id === data.activeId)
            ? data.activeId!
            : (workspaces[0]?.id ?? null),
          agentVisible:
            typeof data.agentVisible === 'boolean' ? data.agentVisible : true,
          terminalVisible:
            typeof data.terminalVisible === 'boolean'
              ? data.terminalVisible
              : true,
        };
      },
      partialize: ({
        workspaces,
        activeId,
        agentVisible,
        terminalVisible,
      }) => ({ workspaces, activeId, agentVisible, terminalVisible }),
    },
  ),
);
