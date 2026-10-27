import { Channel, invoke, isTauri } from '@tauri-apps/api/core';
export const desktop = isTauri();
export interface Host {
  id: string;
  name: string;
  target: string;
  username: string | null;
  port: number | null;
  identityFile: string | null;
  group: string;
  source: 'system' | 'app';
}
export interface HostInventory {
  hosts: Host[];
  warnings: string[];
  systemConfigPath: string;
  appConfigPath: string;
  keyDirectory: string;
}
export interface ResolvedHost {
  hostname: string;
  username: string;
  port: string;
  identityFiles: string[];
}
export interface PublicKey {
  name: string;
  publicKey: string;
  fingerprint: string;
  privatePath: string;
}
export type TerminalEvent =
  | { type: 'data'; data: number[] }
  | { type: 'connected' }
  | { type: 'exit'; code: number | null }
  | { type: 'error'; message: string };
export type TerminalRequest =
  | { type: 'ssh'; hostId: string; directory?: string }
  | { type: 'keygen'; name: string }
  | { type: 'upload'; hostId: string; privatePath: string };
export async function call<T>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  if (!desktop)
    throw new Error('此功能需要在 Rovide 桌面应用中使用。浏览器仅预览界面。');
  return invoke<T>(command, args);
}
export const backend = {
  readProject: async (
    hostId: string,
    root: string,
    path: string,
    action: 'list' | 'read',
  ) => {
    const result = await call<{ json: string }>('read_project', {
      hostId,
      root,
      path,
      action,
    });
    return JSON.parse(result.json) as {
      entries?: { name: string; path: string; directory: boolean }[];
      content?: string;
      path?: string;
    };
  },
  hosts: () => call<HostInventory>('list_hosts'),
  saveHost: (host: Host) => call<Host>('save_host', { host }),
  removeHost: (id: string) => call<void>('remove_host', { id }),
  resolveHost: (id: string) => call<ResolvedHost>('resolve_host', { id }),
  keys: () => call<PublicKey[]>('list_keys'),
  start: (
    request: TerminalRequest,
    onEvent: (event: TerminalEvent) => void,
    cols: number,
    rows: number,
  ) => {
    const onEventChannel = new Channel<TerminalEvent>();
    onEventChannel.onmessage = onEvent;
    const options = { onEvent: onEventChannel };
    if (request.type === 'ssh')
      return call<string>('connect_ssh', {
        ...options,
        hostId: request.hostId,
        directory: request.directory ?? null,
        cols,
        rows,
      });
    if (request.type === 'keygen')
      return call<string>('generate_key', { ...options, name: request.name });
    return call<string>('upload_key', {
      ...options,
      hostId: request.hostId,
      privatePath: request.privatePath,
    });
  },
  write: (id: string, data: string) =>
    call<void>('terminal_write', { id, data }),
  resize: (id: string, cols: number, rows: number) =>
    call<void>('terminal_resize', { id, cols, rows }),
  ack: (id: string, bytes: number) => call<void>('terminal_ack', { id, bytes }),
  close: (id: string) => call<void>('terminal_close', { id }),
};
