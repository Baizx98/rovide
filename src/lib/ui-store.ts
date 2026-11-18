import type { Host } from './backend';
import { appStorage } from './app-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { TerminalThemeMode } from './terminal-appearance';
import type { InterfaceStyle } from './ui-appearance';
import { resolveDurationStyle, type DurationStyle } from './ui-format';
interface Preferences {
  language: 'en' | 'zh-CN';
  interfaceStyle: InterfaceStyle;
  durationFormat: 'units' | 'clock';
  durationSeconds: boolean;
  durationStyle: DurationStyle;
  statusDensity: 'compact' | 'comfortable';
  statusAppearance: 'pills' | 'minimal';
  statusShowLabels: boolean;
  statusShowIdle: boolean;
  statusShowHostAddress: boolean;
  statusDetailed: boolean;
  statusClock: boolean;
  statusClockFormat: '24h' | '24h-seconds' | '12h' | '12h-seconds';
  monitorInterval: 3 | 5 | 10 | 30;
  monitorHistory: boolean;
  statusProject: boolean;
  statusCwd: boolean;
  statusMonitor: boolean;
  statusSessions: boolean;
  statusDuration: boolean;
  statusAgent: boolean;
  statusSftp: boolean;
  statusTerminalLayout: boolean;
  statusErrors: boolean;
  workbenchSidebar: boolean;
  workbenchRightWidth: number;
  workbenchTerminalHeight: number;
  palette: 'default' | keyof typeof import('./bundled-themes').bundledThemes;
  sidebarWidth: number;
  toolsHeight: number;
  environmentHeight: number;
  vaultWidth: number;
  vaultCollapsed: boolean;
  sftpWidth: number;
  terminalWide: boolean;
  hostView: 'grid' | 'list';
  fontSize: number;
  terminalTheme: TerminalThemeMode;
  logsEnabled: boolean;
  cursorBlink: boolean;
  lineHeight: number;
  scrollback: number;
  fontFamily: string;
  sftpShowHidden: boolean;
  sftpDirectoriesFirst: boolean;
  sftpFollowFocus: boolean;
  set: (values: Partial<Omit<Preferences, 'set'>>) => void;
}
export const usePreferences = create<Preferences>()(
  persist(
    (set) => ({
      language: 'en',
      interfaceStyle: 'flat',
      durationFormat: 'units',
      durationSeconds: true,
      durationStyle: 'units-seconds',
      statusDensity: 'comfortable',
      statusAppearance: 'pills',
      statusShowLabels: true,
      statusShowIdle: true,
      statusShowHostAddress: false,
      statusDetailed: true,
      statusClock: false,
      statusClockFormat: '24h',
      monitorInterval: 5,
      monitorHistory: true,
      statusProject: true,
      statusCwd: true,
      statusMonitor: true,
      statusSessions: true,
      statusDuration: true,
      statusAgent: true,
      statusSftp: true,
      statusTerminalLayout: true,
      statusErrors: true,
      workbenchSidebar: true,
      workbenchRightWidth: 360,
      workbenchTerminalHeight: 260,
      palette: 'default',
      sidebarWidth: 246,
      toolsHeight: 146,
      environmentHeight: 180,
      vaultWidth: 220,
      vaultCollapsed: true,
      sftpWidth: 300,
      terminalWide: true,
      hostView: 'grid',
      fontSize: 13,
      terminalTheme: 'auto',
      logsEnabled: true,
      cursorBlink: true,
      lineHeight: 1.4,
      scrollback: 5000,
      fontFamily:
        '"MesloLGS NF", "CaskaydiaCove Nerd Font", "JetBrainsMono Nerd Font", "Cascadia Mono", Consolas, monospace',
      sftpShowHidden: true,
      sftpDirectoriesFirst: true,
      sftpFollowFocus: true,
      set: (values) => set(values),
    }),
    {
      name: 'rovide:preferences',
      version: 1,
      storage: createJSONStorage(() => appStorage),
      merge: (saved, current) => {
        const value = (saved ?? {}) as Partial<Preferences>;
        return {
          ...current,
          ...value,
          durationStyle: resolveDurationStyle(
            value.durationStyle,
            value.durationFormat,
            value.durationSeconds,
          ),
        };
      },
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
  sessionId?: string;
  operation?: string;
  durationMs?: number;
  directory?: string;
}
export interface Snippet {
  id: string;
  name: string;
  command: string;
  package?: string;
  description?: string;
}
export const useVaultData = create<{
  hostDrafts: Host[];
  snippets: Snippet[];
  logs: EventLog[];
  hostSystems: Record<string, string>;
  rememberSystem: (id: string, os: string) => void;
  hostUsage: Record<string, { count: number; last: number }>;
  visit: (id: string) => void;
  save: (snippet: Snippet) => void;
  removeSnippet: (id: string) => void;
  log: (event: Omit<EventLog, 'id' | 'at'>) => void;
}>()(
  persist(
    (set) => ({
      hostDrafts: [],
      snippets: [],
      logs: [],
      hostUsage: {},
      hostSystems: {},
      rememberSystem: (id, os) =>
        set((s) => ({ hostSystems: { ...s.hostSystems, [id]: os } })),
      visit: (id) =>
        set((s) => ({
          hostUsage: {
            ...s.hostUsage,
            [id]: {
              count: (s.hostUsage[id]?.count ?? 0) + 1,
              last: Date.now(),
            },
          },
        })),
      removeSnippet: (id) =>
        set((s) => ({ snippets: s.snippets.filter((v) => v.id !== id) })),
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
      storage: createJSONStorage(() => appStorage),
    },
  ),
);
