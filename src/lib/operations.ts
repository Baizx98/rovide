import { create } from 'zustand';
export const useOperations = create<{
  sftpPending: number;
  vaultHostId?: string;
  vaultActive: boolean;
}>(() => ({
  sftpPending: 0,
  vaultActive: false,
}));
