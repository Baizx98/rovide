import { create } from 'zustand';
export const useOperations = create<{
  sftpPending: number;
  vaultHostId?: string;
  vaultActive: boolean;
  vaultTerminalId?: string;
}>(() => ({
  sftpPending: 0,
  vaultActive: false,
}));
