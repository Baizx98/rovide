import { disposeTerminal } from '../lib/terminal-runtime';
import { usePreferences } from '../lib/ui-store';
import { ResizeHandle } from './ResizeHandle';
import { useEffect, useState } from 'react';
import {
  ArrowUp,
  FileText,
  Folder,
  MessageSquare,
  SquareTerminal,
} from 'lucide-react';
import { useAppStore, GLOBAL, type WorkTab } from '../lib/store';
import { useDockStore } from '../lib/dock-store';
import { DockLayout, type PanelDescriptor } from './DockLayout';
import {
  EnvironmentPanel,
  type EnvironmentInventory,
} from './EnvironmentPanel';
import { ToolsPanel } from './ToolsPanel';
import { ProjectTree } from './ProjectTree';
import {
  ProjectExplorer,
  FileDocument,
  type PreviewDocument,
} from './ProjectExplorer';
import { TerminalView } from './TerminalView';
import { desktop, type Host, type HostInventory } from '../lib/backend';
import type { Project } from '../lib/workspace';

export interface WorkbenchProps {
  visible: boolean;
  inventory?: HostInventory;
  environments?: EnvironmentInventory;
  sidebarVisible: boolean;
  onSelectProject: (id: string) => void;
  onAddProject: (kind: 'ssh' | 'local' | 'wsl', distribution?: string) => void;
  onEditProject: (project: Project) => void;
  onConnect: (host: Host) => void;
  onTerminal: (project?: Project) => void;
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
  const preferences = usePreferences();
  const store = useAppStore(),
    dock = useDockStore();
  const scope = store.activeId ?? GLOBAL;
  const project = store.workspaces.find((p) => p.id === scope);
  const tree = dock.layouts[scope];
  const [documents, setDocuments] = useState<Record<string, PreviewDocument>>(
    {},
  );
  useEffect(() => {
    dock.workspaceChat(scope);
  }, [scope, dock.workspaceChat]);
  const selectConversation = (owner: string, id: string) => {
    store.openConversation(owner, id);
    dock.workspaceChat(owner, true);
  };
  const newConversation = (owner: string) => {
    store.showNewConversation(owner);
    dock.workspaceChat(owner, true);
  };
  const insertInstruction = (text: string) => {
    const id = store.currentConversations[scope];
    const chat = store.conversations[scope]?.find((c) => c.id === id);
    const draft = chat?.draft ?? store.newSessionDrafts[scope] ?? '';
    const next = draft ? `${draft}\n\n${text}` : text;
    if (chat) store.saveDraft(scope, chat.id, next);
    else store.saveNewDraft(scope, next);
    dock.workspaceChat(scope, true);
  };
  const describe = (panel: string): PanelDescriptor => {
    if (panel === 'chat' || panel.startsWith('chat:'))
      return {
        title: 'Agent',
        icon: MessageSquare,
        tabless: true,
        closable: false,
        content: () => (
          <ChatPanel
            scope={scope}
            project={project}
            onSelect={onSelectProject}
          />
        ),
      };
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
        /* Restored invalid paths are ignored. */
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
        const found = l.tabs.find(
          (t) =>
            t.id === id &&
            t.kind === 'terminal' &&
            t.surface !== 'vault' &&
            key !== '__vault_sessions',
        );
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
              tab={tab}
              onClose={() => {
                disposeTerminal(id);
                store.closeTab(owner, id);
                dock.close(scope, 'terminal:' + id);
              }}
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
      <aside
        className="agent-sidebar"
        hidden={!sidebarVisible}
        style={{ width: preferences.sidebarWidth }}
      >
        <ProjectTree
          onSelect={onSelectProject}
          onConversation={selectConversation}
          onNew={newConversation}
          onAdd={() => onAddProject('local')}
          onEdit={onEditProject}
        />
        <ResizeHandle
          axis="horizontal"
          value={preferences.toolsHeight}
          onChange={(toolsHeight) => preferences.set({ toolsHeight })}
          min={90}
          max={240}
          label="调整工具面板高度"
          reverse
        />
        <div
          className="sidebar-tools-wrap"
          style={{ height: preferences.toolsHeight }}
        >
          <ToolsPanel onInsert={insertInstruction} />
        </div>
        <ResizeHandle
          axis="horizontal"
          value={preferences.environmentHeight}
          onChange={(environmentHeight) =>
            preferences.set({ environmentHeight })
          }
          min={90}
          max={340}
          label="调整设备面板高度"
          reverse
        />
        <EnvironmentPanel
          inventory={inventory}
          environments={environments}
          selected={scope}
          onSelect={onSelectProject}
          onAdd={onAddProject}
          onOpenProject={onTerminal}
          onConnect={onConnect}
          visible={visible}
          projectNavigation={false}
        />
      </aside>
      {sidebarVisible && (
        <ResizeHandle
          value={preferences.sidebarWidth}
          onChange={(sidebarWidth) => preferences.set({ sidebarWidth })}
          label="调整项目侧栏宽度"
        />
      )}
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
function ChatPanel({
  scope,
  project,
  onSelect,
}: {
  scope: string;
  project?: Project;
  onSelect: (id: string) => void;
}) {
  const store = useAppStore();
  const chat = store.conversations[scope]?.find(
    (c) => c.id === store.currentConversations[scope],
  );
  return (
    <div className="agent-chat project-chat" aria-label="当前 Agent 会话">
      {chat && (
        <header className="current-session-heading">
          <MessageSquare size={14} />
          <span>{chat.title}</span>
          <small>已保存草稿</small>
        </header>
      )}
      <div className="chat-transcript">
        <div className="new-session-label">
          <span className="welcome-agent-mark">
            <MessageSquare size={25} strokeWidth={1.3} />
          </span>
          <h1>
            {chat
              ? '继续整理这项任务'
              : project
                ? '在项目中开始新的任务'
                : '从一个项目开始'}
          </h1>
          <p>
            {chat
              ? 'Provider 接入后可开始对话。'
              : project
                ? project.name
                : '从左侧添加或选择项目'}
          </p>
        </div>
      </div>
      <div className="agent-composer-area">
        <div className="agent-composer">
          <textarea
            aria-label="Agent 对话草稿"
            placeholder="描述你想完成的任务…"
            value={chat?.draft ?? store.newSessionDrafts[scope] ?? ''}
            maxLength={65536}
            onChange={(e) =>
              chat
                ? store.saveDraft(scope, chat.id, e.target.value)
                : store.saveNewDraft(scope, e.target.value)
            }
          />
          <div className="composer-actions">
            <label
              className="composer-workspace"
              title={project?.directory ?? '选择项目'}
            >
              <Folder size={12} />
              <select
                aria-label="会话工作区"
                value={project?.id ?? ''}
                onChange={(e) => {
                  if (e.target.value) onSelect(e.target.value);
                }}
              >
                <option value="" disabled>
                  选择项目
                </option>
                {store.workspaces.map((p) => (
                  <option value={p.id} key={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <select
              className="composer-provider"
              aria-label="Agent Provider"
              disabled
              title="尚无已接入的 Provider；模型、运行模式与权限选项将在 Provider 提供能力后显示。"
            >
              <option>Provider 未连接</option>
            </select>
            <button disabled aria-label="发送（Provider 未连接）">
              <ArrowUp size={15} />
            </button>
          </div>
        </div>
        <div className="composer-path">
          <span>{project?.directory ?? '未关联项目'}</span>
          <span className="draft-indicator">
            {chat ? '已保存草稿' : '新会话草稿'}
          </span>
        </div>
      </div>
    </div>
  );
}
