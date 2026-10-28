import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.hoisted(() => {
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
  });
});
import { GLOBAL, useAppStore, validLayout } from './store';
import { createWorkspace, type WorkspaceInput } from './workspace';
import { singleWorkspaceChat, group, groups, type DockNode } from './dock';
const input: WorkspaceInput = {
  kind: 'local',
  name: 'Navigation test',
  host: '',
  username: '',
  port: '22',
  directory: 'C:\\projects\\navigation',
};
const saved = (id: string, title: string) => ({
  id,
  title,
  draft: `${title} content`,
  createdAt: 1,
});
describe('project navigation', () => {
  beforeEach(() =>
    useAppStore.setState({
      workspaces: [],
      activeId: null,
      layouts: {},
      conversations: {},
      currentConversations: {},
      newSessionDrafts: {},
      collapsedProjects: {},
    }),
  );
  it('switches history and project atomically without touching terminals', () => {
    const store = useAppStore.getState();
    store.addWorkspace(input);
    const a = useAppStore.getState().activeId!;
    store.addWorkspace({ ...input, name: 'Second' });
    const b = useAppStore.getState().activeId!;
    store.openTab(a, 'terminal', {
      title: 'Running terminal',
      environmentKind: 'local',
    });
    useAppStore.setState({
      conversations: {
        [a]: [saved('a1', 'Saved A')],
        [b]: [saved('b1', 'Saved B')],
      },
    });
    const terminals = useAppStore.getState().layouts[a];
    store.openConversation(a, 'a1');
    expect(useAppStore.getState().activeId).toBe(a);
    expect(useAppStore.getState().currentConversations[a]).toBe('a1');
    store.openConversation(b, 'b1');
    store.selectWorkspace(a);
    expect(useAppStore.getState().currentConversations[a]).toBe('a1');
    expect(useAppStore.getState().layouts[a]).toBe(terminals);
    store.openConversation(b, 'missing');
    expect(useAppStore.getState().activeId).toBe(a);
  });
  it('keeps a new draft per project without creating a history entry or tab', () => {
    const store = useAppStore.getState();
    store.addWorkspace(input);
    const a = useAppStore.getState().activeId!;
    store.showNewConversation(a);
    store.saveNewDraft(a, 'Do this after Provider integration');
    store.showNewConversation(a);
    expect(useAppStore.getState().conversations[a] ?? []).toEqual([]);
    expect(useAppStore.getState().layouts[a].tabs).toEqual([]);
    expect(useAppStore.getState().currentConversations[a]).toBeNull();
    expect(useAppStore.getState().newSessionDrafts[a]).toContain(
      'Provider integration',
    );
    store.addWorkspace({ ...input, name: 'Second' });
    expect(
      useAppStore.getState().newSessionDrafts[useAppStore.getState().activeId!],
    ).toBeUndefined();
  });
  it('rehydrates the selected project, saved history, new draft, and expansion', async () => {
    const store = useAppStore.getState();
    store.addWorkspace(input);
    const id = useAppStore.getState().activeId!;
    useAppStore.setState({
      conversations: { [id]: [saved('existing', 'History')] },
    });
    store.openConversation(id, 'existing');
    store.saveNewDraft(id, 'Separate pending task');
    store.toggleProject(id);
    const json = localStorage.getItem('rovide:config')!;
    useAppStore.setState({
      workspaces: [],
      activeId: null,
      currentConversations: {},
      newSessionDrafts: {},
      collapsedProjects: {},
    });
    localStorage.setItem('rovide:config', json);
    await useAppStore.persist.rehydrate();
    expect(useAppStore.getState().activeId).toBe(id);
    expect(useAppStore.getState().currentConversations[id]).toBe('existing');
    expect(useAppStore.getState().newSessionDrafts[id]).toBe(
      'Separate pending task',
    );
    expect(useAppStore.getState().collapsedProjects[id]).toBe(true);
    store.showNewConversation(id);
    const draftJson = localStorage.getItem('rovide:config')!;
    localStorage.setItem('rovide:config', draftJson);
    await useAppStore.persist.rehydrate();
    expect(useAppStore.getState().currentConversations[id]).toBeNull();
  });
  it('migrates old chat tabs into selection while retaining other layout identities', async () => {
    const project = createWorkspace(input);
    const { environmentId: _, ...old } = project;
    localStorage.setItem(
      'rovide:config',
      JSON.stringify({
        version: 3,
        state: {
          workspaces: [old],
          activeId: project.id,
          conversations: { [project.id]: [saved('old-chat', 'Old history')] },
          layouts: {
            [project.id]: {
              tabs: [
                {
                  id: 'old-tab',
                  kind: 'agent',
                  title: 'Old history',
                  conversationId: 'old-chat',
                },
                {
                  id: 'pty',
                  kind: 'terminal',
                  title: 'PowerShell',
                  environmentKind: 'local',
                },
              ],
              panes: [
                { id: 'pane', tabIds: ['old-tab', 'pty'], activeId: 'old-tab' },
              ],
              focusedPane: 'pane',
              direction: 'horizontal',
            },
          },
        },
      }),
    );
    await useAppStore.persist.rehydrate();
    const state = useAppStore.getState();
    expect(state.currentConversations[project.id]).toBe('old-chat');
    expect(state.conversations[project.id][0].draft).toContain('content');
    expect(state.layouts[project.id].tabs.map((t) => t.id)).toEqual(['pty']);
    expect(state.workspaces[0].environmentId).toBe('local:device');
    expect(validLayout(state.layouts[project.id])).toBe(true);
  });
  it('removes only the project record and detaches terminals to the global scope', () => {
    const store = useAppStore.getState();
    store.addWorkspace(input);
    const id = useAppStore.getState().activeId!;
    const terminal = store.openTab(id, 'terminal', {
      title: 'Keep me',
      environmentKind: 'local',
      directory: input.directory,
    });
    store.removeWorkspace(id);
    expect(useAppStore.getState().workspaces).toEqual([]);
    expect(useAppStore.getState().layouts[GLOBAL].tabs[0].id).toBe(terminal);
    expect(validLayout(useAppStore.getState().layouts[GLOBAL])).toBe(true);
  });
  it('deduplicates old central chat panels without losing file or terminal panels', () => {
    const tree: DockNode = {
      type: 'split',
      id: 'root',
      axis: 'horizontal',
      ratio: 0.6,
      first: group(['chat:one', 'terminal:keep']),
      second: group(['chat:two', 'file:keep']),
    };
    const normalized = singleWorkspaceChat(tree);
    expect(groups(normalized).flatMap((g) => g.tabs)).toEqual([
      'chat',
      'terminal:keep',
      'file:keep',
    ]);
    expect(singleWorkspaceChat(normalized)).toBe(normalized);
  });
});
