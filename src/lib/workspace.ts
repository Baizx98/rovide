export type View = 'workspace' | 'terminal' | 'files' | 'monitor' | 'agent';
export interface Project {
  environmentId: string;
  kind?: 'ssh' | 'local' | 'wsl';
  distribution?: string;
  id: string;
  name: string;
  host: string;
  username: string;
  port: number;
  directory: string;
  hostId?: string;
}
// Existing file and terminal components consume the connection snapshot until
// environment management is separated in stage 2. Project identity stays stable.
export type Workspace = Project;
export function environmentId(
  input: Pick<
    WorkspaceInput,
    'kind' | 'hostId' | 'host' | 'distribution' | 'username' | 'port'
  >,
): string {
  if (input.kind === 'local') return 'local:device';
  if (input.kind === 'wsl') return `wsl:${input.distribution}`;
  return input.hostId
    ? `ssh:${input.hostId}`
    : `ssh:${input.username}@${input.host}:${input.port}`;
}
export interface WorkspaceInput {
  kind?: 'ssh' | 'local' | 'wsl';
  distribution?: string;
  hostId?: string;
  name: string;
  host: string;
  username: string;
  port: string;
  directory: string;
}
export function validateWorkspace(input: WorkspaceInput): string | null {
  if (!input.name.trim()) return '请输入工作区名称。';
  if (
    (!input.kind || input.kind === 'ssh') &&
    (!input.host.trim() || /[\s/@]/.test(input.host))
  )
    return '请输入有效的主机名、IP 或 Tailscale 地址（不含用户名或空格）。';
  if (
    (!input.kind || input.kind === 'ssh') &&
    (!input.username.trim() || /[\s/@]/.test(input.username))
  )
    return '请输入有效的 SSH 用户名。';
  if (
    (!input.kind || input.kind === 'ssh') &&
    (!/^\d+$/.test(input.port) ||
      Number(input.port) < 1 ||
      Number(input.port) > 65535)
  )
    return 'SSH 端口需为 1–65535 之间的整数。';
  if (input.kind === 'wsl' && !input.distribution?.trim())
    return '请选择 WSL 发行版。';
  if (input.kind === 'local') {
    if (
      !/^(?:[a-zA-Z]:[\\/]|\\\\)/.test(input.directory) ||
      /[\r\n\0]/.test(input.directory)
    )
      return '请输入 Windows 绝对路径。';
    return null;
  }
  if (!input.directory.startsWith('/') || /[\r\n\0]/.test(input.directory))
    return '请输入 Linux 绝对路径，例如 /home/user/project。';
  return null;
}
export function createWorkspace(input: WorkspaceInput): Workspace {
  const error = validateWorkspace(input);
  if (error) throw new Error(error);
  return {
    id: crypto.randomUUID(),
    environmentId: environmentId(input),
    name: input.name.trim(),
    host: input.host.trim(),
    username: input.username.trim(),
    port: Number(input.port),
    directory: input.directory.trim(),
    hostId: input.hostId,
    kind: input.kind ?? 'ssh',
    distribution: input.distribution,
  };
}
export function isWorkspace(value: unknown): value is Workspace {
  if (!value || typeof value !== 'object') return false;
  const w = value as Record<string, unknown>;
  return (
    typeof w.id === 'string' &&
    typeof w.name === 'string' &&
    typeof w.host === 'string' &&
    typeof w.username === 'string' &&
    typeof w.port === 'number' &&
    typeof w.directory === 'string' &&
    (w.kind === undefined ||
      ['ssh', 'local', 'wsl'].includes(w.kind as string)) &&
    (w.distribution === undefined || typeof w.distribution === 'string') &&
    (w.environmentId === undefined || typeof w.environmentId === 'string') &&
    !validateWorkspace({
      name: w.name,
      host: w.host,
      username: w.username,
      port: String(w.port),
      directory: w.directory,
      kind: w.kind as WorkspaceInput['kind'],
      distribution: w.distribution as string | undefined,
    })
  );
}
export function migrateProject(project: Workspace): Project {
  const {
    openFiles: _files,
    terminalIds: _terminals,
    agentSessionIds: _agents,
    ...rest
  } = project as Workspace & Record<string, unknown>;
  return {
    ...rest,
    environmentId:
      project.environmentId ||
      environmentId({ ...project, port: String(project.port) }),
  } as Project;
}
