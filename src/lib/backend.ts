import { Channel, invoke, isTauri } from '@tauri-apps/api/core';
import type {
  WebdavSyncStatus,
  WebdavSyncPreview,
  SyncChoice,
} from './webdav-sync';
import { useOperations } from './operations';
export const desktop = isTauri();
export interface HostProxy {
  protocol: 'http' | 'socks5';
  hostname: string;
  port: number;
  username: string;
  hasPassword?: boolean;
}
export interface Host {
  workspace?: import('./routes').Workspace;
  id: string;
  name: string;
  target: string;
  username: string | null;
  port: number | null;
  identityFile: string | null;
  group: string;
  source: 'system' | 'app';
  tags?: string[];
  proxyJump?: string | null;
  identityId?: string | null;
  jumpHosts?: string[];
  proxyCommand?: string | null;
  proxy?: HostProxy | null;
  environment?: string;
}
export interface Identity {
  id: string;
  name: string;
  username: string;
  identityFile: string | null;
}
export interface SftpEntry {
  name: string;
  path: string;
  directory: boolean;
  size: number;
  permissions: number;
  uid: number | null;
  gid: number | null;
  owner: string | null;
  group: string | null;
  modified: number | null;
  fileType: 'file' | 'directory' | 'symlink' | 'other';
  symlink: boolean;
  linkTarget: string | null;
  targetDirectory: boolean;
}
export interface SftpResult {
  path: string;
  entries: SftpEntry[];
  content: string | null;
  bytes: number;
}
export interface FileVersion {
  hash: string;
  size: number;
  permissions: number;
  uid: number | null;
  gid: number | null;
  modified: number | null;
}
export interface RemoteDocument {
  path: string;
  canonicalPath: string;
  content: string;
  version: FileVersion;
  bom: boolean;
}
export type RemoteSaveResult =
  | {
      status: 'saved';
      document: RemoteDocument;
      atomic: boolean;
      durable: boolean;
    }
  | { status: 'conflict'; remote: RemoteDocument | null; reason: string };
export interface HostMetrics {
  uptime: number;
  clock: number;
  loads: number[];
  users: string[];
  processes: string[];
  latency: number | null;
  cpuPercent: number;
  memoryUsed: number;
  memoryTotal: number;
  primaryInterface: string | null;
  network: { name: string; receive: number; transmit: number }[];
  disks: { name: string; read: number; write: number }[];
  mounts: {
    device: string;
    mount: string;
    total: number;
    used: number;
    available: number;
  }[];
  gpus: {
    users?: { name: string; mib: number }[];
    used?: number | null;
    total?: number | null;
    detail?: string;
    id: string;
    name: string;
    percent: number | null;
  }[];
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
  proxyJump?: string | null;
  proxyCommand?: string | null;
}
export interface PublicKey {
  id?: string;
  algorithm?: string;
  source?: string;
  encrypted?: boolean;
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
export type AgentCli = 'codex' | 'claude' | 'gemini';
export type TerminalRequest =
  | { type: 'local'; directory?: string; agent?: AgentCli }
  | { type: 'wsl'; distribution: string; directory?: string }
  | {
      type: 'ssh';
      hostId: string;
      directory?: string;
      persistentSession?: string;
    }
  | { type: 'keygen'; name: string; algorithm?: 'ed25519' | 'rsa' }
  | { type: 'upload'; hostId: string; privatePath: string };
export async function call<T>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  if (!desktop)
    throw new Error('此功能需要在 Rovide 桌面应用中使用。浏览器仅预览界面。');
  return invoke<T>(command, args);
}
export interface EnvironmentConnection {
  id: string;
  status: 'connecting' | 'connected' | 'disconnected' | 'error';
  message: string;
}
export const backend = {
  readRemoteImage: (hostId: string, path: string) =>
    call<string>('preview_remote_image', { hostId, path }),
  readRemote: (hostId: string, path: string) =>
    call<RemoteDocument>('open_remote_file', { hostId, path }),
  saveRemote: (
    hostId: string,
    path: string,
    content: string,
    bom: boolean,
    expected: FileVersion | null,
    canonical: string | null,
  ) =>
    call<RemoteSaveResult>('save_remote_file', {
      hostId,
      path,
      content,
      bom,
      expected,
      canonical,
    }),
  openVSCode: (hostId: string, path: string) =>
    call<void>('open_remote_vscode', { hostId, path }),
  environmentConnections: () =>
    call<EnvironmentConnection[]>('list_environment_connections'),
  connectEnvironment: (kind: 'ssh' | 'wsl', target: string) =>
    call<void>('connect_environment', { kind, target }),
  disconnectEnvironment: (id: string) =>
    call<void>('disconnect_environment', { id }),
  webdavSettings: () =>
    call<{
      endpoint: string;
      username: string;
      hasPassword: boolean;
      directory: string;
    }>('read_webdav_settings'),
  testWebdav: (endpoint: string, username: string, password: string) =>
    call<string>('test_webdav_connection', {
      endpoint,
      username,
      password: password || null,
    }),
  saveWebdavSettings: (endpoint: string, username: string, password: string) =>
    call<void>('save_webdav_settings', {
      endpoint,
      username,
      password: password || null,
    }),
  webdavSyncStatus: () => call<WebdavSyncStatus>('webdav_sync_status'),
  previewWebdavSync: (phrase: string, requestId: string) =>
    call<WebdavSyncPreview>('preview_webdav_sync', { phrase, requestId }),
  commitWebdavSync: (
    id: string,
    choices: { id: string; choice: SyncChoice }[],
  ) => call<void>('commit_webdav_sync', { id, choices }),
  cancelWebdavSync: (id?: string) =>
    call<void>('cancel_webdav_sync', { id: id ?? null }),
  enableWebdavSync: (enabled: boolean) =>
    call<void>('enable_webdav_sync', { enabled }),
  forgetWebdavAccount: () => call<void>('forget_webdav_account'),
  identities: () => call<Identity[]>('list_identities'),
  saveIdentity: (identity: Identity, password?: string) =>
    call<Identity>('save_identity', { identity, password: password || null }),
  tags: (id: string, tags: string[]) =>
    call<void>('set_host_tags', { id, tags }),
  sftp: async (
    hostId: string,
    action: string,
    path: string,
    localPath?: string,
    target?: string,
  ) => {
    useOperations.setState((s) => ({ sftpPending: s.sftpPending + 1 }));
    try {
      return await call<SftpResult>('sftp_operation', {
        hostId,
        action,
        path,
        localPath: localPath ?? null,
        target: target ?? null,
      });
    } finally {
      useOperations.setState((s) => ({
        sftpPending: Math.max(0, s.sftpPending - 1),
      }));
    }
  },
  environments: () =>
    call<{ localName: string; localHome: string; wslDistributions: string[] }>(
      'list_environments',
    ),
  metrics: (hostId: string) => call<HostMetrics>('sample_host', { hostId }),
  readProject: async (
    hostId: string | undefined,
    root: string,
    path: string,
    action: 'list' | 'read',
    kind: 'ssh' | 'local' | 'wsl' = 'ssh',
    distribution?: string,
  ) => {
    const result = await call<{ json: string }>('read_project', {
      hostId: hostId ?? null,
      root,
      path,
      action,
      kind,
      distribution: distribution ?? null,
    });
    return JSON.parse(result.json) as {
      entries?: { name: string; path: string; directory: boolean }[];
      content?: string;
      path?: string;
    };
  },
  hosts: () => call<HostInventory>('list_hosts'),
  saveHost: (host: Host, password?: string, proxyPassword?: string) =>
    call<Host>('save_host', {
      host,
      password: password ?? null,
      proxyPassword: proxyPassword ?? null,
    }),
  removeHost: (id: string) => call<void>('remove_host', { id }),
  resolveHost: (id: string) => call<ResolvedHost>('resolve_host', { id }),
  pickPrivateKey: () => call<string | null>('pick_private_key'),
  pickTerminalFolder: () => call<string | null>('pick_terminal_folder'),
  pickTransferPath: (save: boolean) =>
    call<string | null>('pick_transfer_path', { save }),
  registerPrivateKey: (path: string, label: string, managed = true) =>
    call<PublicKey>('register_private_key', { path, label, managed }),
  previewKey: (path: string | null, text: string | null) =>
    call<PublicKey>('preview_private_key', { path, text }),
  importKeyText: (text: string, label: string) =>
    call<PublicKey>('import_key_text', { text, label }),
  removeKey: (id: string) => call<void>('remove_vault_key', { id }),
  createVaultKey: (name: string, algorithm: string) =>
    call<PublicKey>('create_vault_key', { name, algorithm }),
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
    if (request.type === 'local' || request.type === 'wsl')
      return call<string>('open_environment', {
        ...options,
        kind: request.type,
        agent: request.type === 'local' ? request.agent : null,
        directory: request.directory ?? null,
        distribution: request.type === 'wsl' ? request.distribution : null,
        cols,
        rows,
      });
    if (request.type === 'ssh')
      return call<string>('connect_ssh', {
        ...options,
        hostId: request.hostId,
        persistentSession: request.persistentSession ?? null,
        directory: request.directory ?? null,
        cols,
        rows,
      });
    if (request.type === 'keygen')
      return call<string>('generate_key', {
        ...options,
        name: request.name,
        algorithm: request.algorithm ?? 'ed25519',
      });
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
