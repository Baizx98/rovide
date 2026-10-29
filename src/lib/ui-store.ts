import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
interface Preferences {
  sidebarWidth: number;
  toolsHeight: number;
  environmentHeight: number;
  vaultWidth: number;
  sftpWidth: number;
  terminalWide: boolean;
  hostView: 'grid' | 'list';
  fontSize: number;
  logsEnabled: boolean;
  set: (values: Partial<Omit<Preferences, 'set'>>) => void;
}
export const usePreferences = create<Preferences>()(
  persist(
    (set) => ({
      sidebarWidth: 246,
      toolsHeight: 146,
      environmentHeight: 180,
      vaultWidth: 220,
      sftpWidth: 300,
      terminalWide: true,
      hostView: 'grid',
      fontSize: 13,
      logsEnabled: true,
      set: (values) => set(values),
    }),
    {
      name: 'rovide:preferences',
      version: 1,
      storage: createJSONStorage(() => localStorage),
    },
  ),
);
export interface EventLog {
  id: string;
  at: number;
  category: 'terminal' | 'sftp' | 'config';
  target: string;
  event: string;
  detail?: string;
}
export interface Snippet {
  id: string;
  name: string;
  command: string;
}
export const useVaultData = create<{
  snippets: Snippet[];
  logs: EventLog[];
  save: (snippet: Snippet) => void;
  log: (event: Omit<EventLog, 'id' | 'at'>) => void;
}>()(
  persist(
    (set) => ({
      snippets: [],
      logs: [],
      save: (snippet) =>
        set((s) => ({
          snippets: [...s.snippets.filter((v) => v.id !== snippet.id), snippet],
        })),
      log: (event) => {
        if (usePreferences.getState().logsEnabled)
          set((s) => ({
            logs: [
              { ...event, id: crypto.randomUUID(), at: Date.now() },
              ...s.logs,
            ].slice(0, 1000),
          }));
      },
    }),
    {
      name: 'rovide:vault-data',
      version: 1,
      storage: createJSONStorage(() => localStorage),
    },
  ),
);
