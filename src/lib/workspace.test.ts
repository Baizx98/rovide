import { describe, expect, it, beforeEach, vi } from 'vitest';
import {
  createWorkspace,
  isWorkspace,
  validateWorkspace,
  type WorkspaceInput,
} from './workspace';
import { useAppStore } from './store';

vi.hoisted(() => {
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
      clear: () => values.clear(),
    },
  });
});

const input: WorkspaceInput = {
  name: 'Research',
  host: 'lab.tailnet.ts.net',
  username: 'student',
  port: '22',
  directory: '/home/student/project',
};
describe('workspace configuration', () => {
  it('stores local and WSL projects with their actual transport', () => {
    const local = createWorkspace({
      ...input,
      kind: 'local',
      host: '',
      username: '',
      directory: 'C:\\Users\\developer\\project',
    });
    expect(isWorkspace(local)).toBe(true);
    expect(
      validateWorkspace({ ...input, kind: 'local', directory: '/linux/path' }),
    ).toBeTruthy();
    const wsl = createWorkspace({
      ...input,
      kind: 'wsl',
      host: '',
      username: '',
      distribution: 'Ubuntu',
    });
    expect(isWorkspace(wsl)).toBe(true);
    expect(validateWorkspace({ ...input, kind: 'wsl' })).toBeTruthy();
  });
  it('accepts a Tailscale hostname and keeps future runtime contexts empty', () => {
    const workspace = createWorkspace(input);
    expect(workspace.port).toBe(22);
    expect(isWorkspace(workspace)).toBe(true);
    expect(workspace.environmentId).toBe('ssh:student@lab.tailnet.ts.net:22');
    expect(workspace).not.toHaveProperty('terminalIds');
    expect(workspace).not.toHaveProperty('agentSessionIds');
  });
  it.each([
    { host: 'user@host' },
    { host: 'bad host' },
    { port: '0' },
    { port: '65536' },
    { port: '22.2' },
    { port: '2e2' },
    { username: 'bad user' },
    { directory: 'relative/path' },
    { directory: '/home\n/unsafe' },
    { name: ' ' },
  ])('rejects invalid input %j', (patch) => {
    expect(validateWorkspace({ ...input, ...patch })).toBeTruthy();
    expect(() => createWorkspace({ ...input, ...patch })).toThrow();
  });
  it('rejects corrupted persisted contexts', () => {
    expect(isWorkspace({ ...createWorkspace(input), port: -1 })).toBe(false);
    expect(isWorkspace({ ...createWorkspace(input), environmentId: 42 })).toBe(
      false,
    );
    expect(isWorkspace(null)).toBe(false);
  });
});
describe('workspace switching', () => {
  beforeEach(() => useAppStore.setState({ workspaces: [], activeId: null }));
  it('isolates workspace identities and preserves context on switching', () => {
    useAppStore.getState().addWorkspace(input);
    const first = useAppStore.getState().activeId!;
    useAppStore
      .getState()
      .addWorkspace({ ...input, name: 'Second', directory: '/srv/second' });
    const second = useAppStore.getState().activeId!;
    expect(second).not.toBe(first);
    useAppStore.getState().selectWorkspace(first);
    expect(
      useAppStore.getState().workspaces.find((w) => w.id === first)?.directory,
    ).toBe(input.directory);
    useAppStore.getState().selectWorkspace('missing');
    expect(useAppStore.getState().activeId).toBe(first);
    useAppStore.getState().removeWorkspace(first);
    expect(useAppStore.getState().activeId).toBe(second);
    useAppStore.getState().removeWorkspace(second);
    expect(useAppStore.getState().activeId).toBeNull();
  });
  it('restores workspace and layout from local configuration', async () => {
    useAppStore.getState().addWorkspace(input);
    const id = useAppStore.getState().activeId;
    useAppStore.getState().mergePanes(id!);
    const saved = localStorage.getItem('rovide:config')!;
    useAppStore.setState({
      workspaces: [],
      activeId: null,
      layouts: {},
    });
    localStorage.setItem('rovide:config', saved);
    await useAppStore.persist.rehydrate();
    expect(useAppStore.getState().activeId).toBe(id);
    expect(useAppStore.getState().workspaces[0].host).toBe(input.host);
    expect(useAppStore.getState().layouts[id!].panes).toHaveLength(1);
  });
  it('drops invalid saved workspaces and stale active identifiers', async () => {
    localStorage.setItem(
      'rovide:config',
      JSON.stringify({
        version: 1,
        state: {
          workspaces: [{ id: 'broken' }],
          activeId: 'broken',
          agentVisible: 'bad',
        },
      }),
    );
    await useAppStore.persist.rehydrate();
    expect(useAppStore.getState().workspaces).toEqual([]);
    expect(useAppStore.getState().activeId).toBeNull();
    expect(useAppStore.getState().layouts).toEqual({});
  });
});
