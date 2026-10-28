import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.hoisted(() => {
  const data = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => data.set(k, v),
      removeItem: (k: string) => data.delete(k),
    },
  });
});
import { GLOBAL, initialLayout, useAppStore, validLayout } from './store';
describe('project layout and conversation history', () => {
  beforeEach(() =>
    useAppStore.setState({
      workspaces: [],
      layouts: {},
      conversations: {},
      activeId: null,
    }),
  );
  it('starts without fake conversations or placeholder terminals', () => {
    const l = initialLayout();
    expect(l.tabs).toEqual([]);
    expect(validLayout(l)).toBe(true);
  });
  it('selects saved history without creating a central conversation tab', () => {
    const s = useAppStore.getState();
    const id = 'saved';
    useAppStore.setState({
      conversations: {
        [GLOBAL]: [{ id, title: 'Draft', draft: '', createdAt: 1 }],
      },
    });
    s.saveDraft(GLOBAL, id, 'Review the terminal\nMore context');
    expect(useAppStore.getState().conversations[GLOBAL][0].draft).toContain(
      'More context',
    );
    s.openConversation(GLOBAL, id);
    s.openConversation(GLOBAL, id);
    expect(useAppStore.getState().layouts[GLOBAL]).toBeUndefined();
    expect(useAppStore.getState().currentConversations[GLOBAL]).toBe(id);
  });
  it('splits and merges without duplicating a terminal identity', () => {
    const s = useAppStore.getState();
    const a = s.openTab(GLOBAL, 'terminal');
    const b = s.openTab(GLOBAL, 'terminal');
    s.splitTab(GLOBAL, b, 'horizontal');
    let l = useAppStore.getState().layouts[GLOBAL];
    expect(l.panes).toHaveLength(2);
    expect(validLayout(l)).toBe(true);
    s.moveTab(GLOBAL, a, l.panes[1].id);
    l = useAppStore.getState().layouts[GLOBAL];
    expect(l.panes).toHaveLength(1);
    expect(l.tabs).toHaveLength(2);
    s.splitTab(GLOBAL, b, 'vertical');
    s.mergePanes(GLOBAL);
    expect(validLayout(useAppStore.getState().layouts[GLOBAL])).toBe(true);
  });
  it('isolates drafts between projects and deletes only the requested history', () => {
    const s = useAppStore.getState();
    const a = 'a',
      b = 'b';
    useAppStore.setState({
      conversations: {
        a: [{ id: a, title: 'A', draft: '', createdAt: 1 }],
        b: [{ id: b, title: 'B', draft: '', createdAt: 2 }],
      },
    });
    s.saveDraft('a', a, 'Project A');
    expect(useAppStore.getState().conversations.b[0].draft).toBe('');
    s.removeConversation('a', a);
    expect(useAppStore.getState().conversations.a).toEqual([]);
    expect(useAppStore.getState().conversations.b[0].id).toBe(b);
  });
  it.each([
    null,
    { tabs: [null], panes: [], direction: 'horizontal' },
    { ...initialLayout(), panes: [null] },
  ])('rejects corrupt layout without throwing', (value) => {
    expect(validLayout(value)).toBe(false);
  });
  it('removes only the known old demo projects during migration', async () => {
    const base = {
      id: 'demo',
      name: '界面验收 A',
      host: 'preview-a.invalid',
      username: 'demo',
      port: 22,
      directory: '/home/demo/project-a',
      openFiles: [],
      terminalIds: [],
      agentSessionIds: [],
    };
    localStorage.setItem(
      'rovide:config',
      JSON.stringify({
        version: 2,
        state: {
          workspaces: [
            base,
            { ...base, id: 'real', name: 'Actual project', host: 'lab' },
          ],
          activeId: 'demo',
          layouts: {},
        },
      }),
    );
    await useAppStore.persist.rehydrate();
    expect(useAppStore.getState().workspaces.map((w) => w.id)).toEqual([
      'real',
    ]);
    expect(useAppStore.getState().activeId).toBe('real');
  });
});
