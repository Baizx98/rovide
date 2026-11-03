import { appStorage } from './app-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
export type ToolKind = 'skill' | 'instruction' | 'mcp';
export interface ToolConfig {
  id: string;
  kind: ToolKind;
  name: string;
  value: string;
  enabled: boolean;
}
interface ToolsState {
  items: ToolConfig[];
  save: (value: Omit<ToolConfig, 'id'> & { id?: string }) => void;
  remove: (id: string) => void;
}
export const useToolsStore = create<ToolsState>()(
  persist(
    (set) => ({
      items: [],
      save: (value) => {
        if (!value.name.trim() || !value.value.trim())
          throw Error('请填写名称和配置内容。');
        if (value.name.length > 100 || value.value.length > 32768)
          throw Error('配置内容超出长度限制。');
        const item = {
          ...value,
          id: value.id ?? crypto.randomUUID(),
          name: value.name.trim(),
        };
        set((s) => ({
          items: s.items.some((i) => i.id === item.id)
            ? s.items.map((i) => (i.id === item.id ? item : i))
            : [...s.items, item],
        }));
      },
      remove: (id) =>
        set((s) => ({ items: s.items.filter((i) => i.id !== id) })),
    }),
    {
      name: 'rovide:tools',
      version: 1,
      storage: createJSONStorage(() => appStorage),
      merge: (saved, current) => {
        const items = (saved as Partial<ToolsState>)?.items;
        return {
          ...current,
          items: Array.isArray(items)
            ? items.filter(
                (i) =>
                  i &&
                  typeof i.id === 'string' &&
                  ['skill', 'instruction', 'mcp'].includes(i.kind) &&
                  typeof i.name === 'string' &&
                  typeof i.value === 'string' &&
                  typeof i.enabled === 'boolean',
              )
            : [],
        };
      },
    },
  ),
);
