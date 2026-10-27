import { useEffect, useState } from 'react';
import {
  ArrowUp,
  ChevronDown,
  FileText,
  Folder,
  MessageSquare,
  MoreHorizontal,
  Plus,
  Search,
  SquareTerminal,
  X,
} from 'lucide-react';
import { useAppStore, GLOBAL, type WorkTab } from '../lib/store';
import { useDockStore } from '../lib/dock-store';
import { type DockNode, panelGroup } from '../lib/dock';
import { DockLayout, PANEL_DRAG, type PanelDescriptor } from './DockLayout';
import {
  EnvironmentPanel,
  type EnvironmentInventory,
} from './EnvironmentPanel';
import { ToolsPanel } from './ToolsPanel';
import {
  ProjectExplorer,
  FileDocument,
  type PreviewDocument,
} from './ProjectExplorer';
import { TerminalView } from './TerminalView';
import { desktop, type Host, type HostInventory } from '../lib/backend';
import type { Workspace } from '../lib/workspace';
export interface WorkbenchProps {
  visible: boolean;
  inventory?: HostInventory;
  environments?: EnvironmentInventory;
  sidebarVisible: boolean;
  onSelectProject: (id: string) => void;
  onAddProject: (kind: 'ssh' | 'local' | 'wsl', distribution?: string) => void;
  onEditProject: (project: Workspace) => void;
  onConnect: (host: Host) => void;
  onTerminal: (project?: Workspace) => void;
}
export function Workbench({
  visible,
  inventory,
  environments,
  sidebarVisible,
  onSelectProject,
  onAddProject,
  onEditProject,
  onConnect,
  onTerminal,
}: WorkbenchProps) {
  const store = useAppStore();
  const dock = useDockStore();
  const scope = store.activeId ?? GLOBAL;
  const project = store.workspaces.find((p) => p.id === scope);
  const chats = store.conversations[scope] ?? [];
  const tree = dock.layouts[scope];
  const [search, setSearch] = useState('');
  const [searching, setSearching] = useState(false);
  const [documents, setDocuments] = useState<Record<string, PreviewDocument>>(
    {},
  );
  useEffect(() => {
    dock.ensure(scope);
  }, [scope, dock.ensure]);
  const selectChat = (id: string) => {
    store.openConversation(scope, id);
    dock.focusChat(scope, `chat:${id}`);
  };
  const newChat = () => {
    const id = store.newConversation(scope);
    dock.focusChat(scope, `chat:${id}`);
  };
  const insertInstruction = (text: string) => {
    let id = tree ? activeChat(tree) : undefined;
    if (!id || !chats.some((c) => c.id === id))
      id = store.newConversation(scope);
    const current =
      useAppStore.getState().conversations[scope]?.find((c) => c.id === id)
        ?.draft ?? '';
    store.saveDraft(scope, id, current ? `${current}\n\n${text}` : text);
    dock.focusChat(scope, `chat:${id}`);
  };
  const describe = (panel: string): PanelDescriptor => {
    if (panel === 'chat' || panel.startsWith('chat:')) {
      const id = panel === 'chat' ? chats[0]?.id : panel.slice(5),
        chat = chats.find((c) => c.id === id);
      return {
        title: chat?.title ?? '新会话',
        icon: MessageSquare,
        content: () => (
          <ChatPanel scope={scope} conversationId={id} project={project} />
        ),
      };
    }
    if (panel === 'files')
      return {
        title: '文件',
        icon: Folder,
        content: () => (
          <ProjectExplorer
            project={project}
            onPreview={(file) => {
              const key = `file:${encodeURIComponent(file.path)}`;
              setDocuments((s) => ({ ...s, [`${scope}:${key}`]: file }));
              dock.open(scope, key, 'main');
            }}
          />
        ),
      };
    if (panel.startsWith('file:')) {
      const file = documents[`${scope}:${panel}`];
      let name = '文件预览';
      try {
        name = decodeURIComponent(panel.slice(5)).split('/').at(-1) ?? name;
      } catch {
        /* Invalid restored paths are not executed. */
      }
      return {
        title: name,
        icon: FileText,
        content: () => <FileDocument file={file} />,
      };
    }
    if (panel.startsWith('terminal:')) {
      const id = panel.slice(9);
      let tab: WorkTab | undefined,
        owner = scope;
      for (const [key, l] of Object.entries(store.layouts)) {
        const found = l.tabs.find((t) => t.id === id && t.kind === 'terminal');
        if (found) {
          tab = found;
          owner = key;
          break;
        }
      }
      const host = inventory?.hosts.find((h) => h.id === tab?.hostId);
      return {
        title: tab ? `终端 · ${tab.title}` : '终端',
        icon: SquareTerminal,
        content: (active) =>
          tab ? (
            <TerminalView
              tab={tab!}
              host={host}
              visible={active}
              onBind={(hostId) => store.updateTab(owner, id, { hostId })}
            />
          ) : (
            <div className="quiet-empty">此终端已关闭</div>
          ),
      };
    }
    return {
      title: '终端',
      icon: SquareTerminal,
      content: () => (
        <div className="quiet-empty">
          {desktop ? '从环境区域打开终端' : '终端需要桌面应用'}
        </div>
      ),
    };
  };
  return (
    <div
      className="workbench-page"
      style={{ display: visible ? 'flex' : 'none' }}
    >
      <aside className="agent-sidebar" hidden={!sidebarVisible}>
        <section className="sessions-section">
          <div className="sessions-heading">
            <h2>会话</h2>
            <button
              className="icon-button"
              title="搜索会话"
              aria-label="搜索会话"
              onClick={() => setSearching(!searching)}
            >
              <Search size={14} />
            </button>
            <button
              className="icon-button"
              title="新建会话"
              aria-label="新建会话"
              onClick={newChat}
            >
              <Plus size={16} />
            </button>
          </div>
          <div className="session-project">
            <Folder size={13} />
            <select
              aria-label="当前项目"
              value={store.activeId ?? ''}
              onChange={(e) =>
                e.target.value
                  ? onSelectProject(e.target.value)
                  : store.selectWorkspace(null)
              }
            >
              <option value="">临时工作区</option>
              {store.workspaces.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            {project && (
              <button
                className="icon-button"
                title="项目设置"
                aria-label="项目设置"
                onClick={() => onEditProject(project)}
              >
                <MoreHorizontal size={14} />
              </button>
            )}
          </div>
          {searching && (
            <label className="session-search">
              <Search size={12} />
              <input
                autoFocus
                aria-label="会话关键字"
                placeholder="搜索会话"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
          )}
          <div className="session-history">
            {chats
              .filter((c) =>
                c.title.toLowerCase().includes(search.toLowerCase()),
              )
              .map((chat) => (
                <div
                  className={`session-history-row ${tree && panelGroup(tree, `chat:${chat.id}`)?.active === `chat:${chat.id}` ? 'selected' : ''}`}
                  key={chat.id}
                  draggable
                  onDragStart={(e) =>
                    e.dataTransfer.setData(
                      PANEL_DRAG,
                      JSON.stringify({ scope, panel: `chat:${chat.id}` }),
                    )
                  }
                >
                  <button onClick={() => selectChat(chat.id)}>
                    <MessageSquare size={13} />
                    <span>{chat.title}</span>
                    <small>草稿</small>
                  </button>
                  <button
                    className="history-close"
                    title="移除会话"
                    aria-label={`移除会话 ${chat.title}`}
                    onClick={() => {
                      store.removeConversation(scope, chat.id);
                      dock.close(scope, `chat:${chat.id}`);
                    }}
                  >
                    <X size={11} />
                  </button>
                </div>
              ))}
            {!chats.length && <div className="empty-caption">暂无会话</div>}
          </div>
        </section>
        <ToolsPanel onInsert={insertInstruction} />
        <EnvironmentPanel
          inventory={inventory}
          environments={environments}
          selected={scope}
          onSelect={onSelectProject}
          onAdd={onAddProject}
          onOpenProject={onTerminal}
          onConnect={onConnect}
          visible={visible}
        />
      </aside>
      <main className="agent-dock-area">
        {tree && (
          <DockLayout
            scope={scope}
            tree={tree}
            describe={describe}
            visible={visible}
          />
        )}
      </main>
    </div>
  );
}
function activeChat(tree: DockNode): string | undefined {
  if (tree.type === 'group')
    return tree.active.startsWith('chat:') ? tree.active.slice(5) : undefined;
  return activeChat(tree.first) ?? activeChat(tree.second);
}
function ChatPanel({
  scope,
  conversationId,
  project,
}: {
  scope: string;
  conversationId?: string;
  project?: Workspace;
}) {
  const store = useAppStore();
  const chat = store.conversations[scope]?.find((c) => c.id === conversationId);
  const [localDraft, setLocalDraft] = useState('');
  useEffect(() => setLocalDraft(''), [scope, conversationId]);
  return (
    <div className="agent-chat">
      <header className="chat-context">
        <div>
          <span className="agent-avatar">
            <span />
          </span>
          <span>Codex</span>
          <ChevronDown size={11} />
        </div>
        {project && (
          <span className="chat-context-project" title={project.directory}>
            <Folder size={11} />
            <span>{project.name}</span>
          </span>
        )}
      </header>
      <div className="chat-transcript">
        <div className="new-session-label">
          <MessageSquare size={22} strokeWidth={1.2} />
          <h1>{chat?.title === '新对话' || !chat ? '新会话' : chat.title}</h1>
        </div>
      </div>
      <div className="agent-composer-area">
        <div className="agent-composer">
          <textarea
            aria-label="Agent 对话草稿"
            placeholder="描述你想完成的任务…"
            value={chat?.draft ?? localDraft}
            maxLength={65536}
            onChange={(e) => {
              if (chat) store.saveDraft(scope, chat.id, e.target.value);
              else {
                const id = store.newConversation(scope);
                store.saveDraft(scope, id, e.target.value);
                useDockStore.getState().focusChat(scope, `chat:${id}`);
                setLocalDraft(e.target.value);
              }
            }}
          />
          <div className="composer-actions">
            <span className="composer-mode">
              Agent
              <ChevronDown size={10} />
            </span>
            <span className="provider-note">Provider 未连接</span>
            <button disabled aria-label="发送（Provider 未连接）">
              <ArrowUp size={15} />
            </button>
          </div>
        </div>
        <div className="composer-path">
          <Folder size={10} />
          <span>{project?.directory ?? '未关联项目'}</span>
          <span className="draft-indicator">本机草稿</span>
        </div>
      </div>
    </div>
  );
}
