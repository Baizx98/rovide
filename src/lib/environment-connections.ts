import { create } from 'zustand';
import type { EnvironmentConnection } from './backend';
export const useEnvironmentConnections = create<{
  connections: EnvironmentConnection[];
  setConnections: (connections: EnvironmentConnection[]) => void;
}>((set) => ({
  connections: [],
  setConnections: (connections) => set({ connections }),
}));
