import { t } from '../lib/i18n';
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
  PanelLeft,
  FolderOpen,
  PanelBottom,
  X,
  Plus,
  ArrowLeft,
} from 'lucide-react';
import { useAppStore, GLOBAL, type WorkTab } from '../lib/store';
import { useDockStore } from '../lib/dock-store';
import { type PanelDescriptor } from './DockLayout';
import { groups } from '../lib/dock';
import { Select } from './ui/Select';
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
import {
  desktop,
  type HostInventory,
  type TerminalRequest,
} from '../lib/backend';
import type { Project } from '../lib/workspace';

export interface WorkbenchProps {
  visible: boolean;
  inventory?: HostInventory;
  environments?: EnvironmentInventory;
  sidebarVisible: boolean;
  onSelectProject: (id: string) => void;
  onAddProject: (kind: 'ssh' | 'local' | 'wsl', distribution?: string) => void;
  onEditProject: (project: Project) => void;
  onTerminal: (project?: Project) => void;
  onLaunchTerminal: (request: TerminalRequest, title: string) => void;
}
export function Workbench({
  visible,
  inventory,
  environments,
  sidebarVisible,
  onSelectProject,
  onAddProject,
  onEditProject,
  onTerminal,
  onLaunchTerminal,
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
  const [rightOpen, setRightOpen] = useState<Record<string, boolean>>({});
  const [activeFile, setActiveFile] = useState<Record<string, string>>({});

  const tabs = (store.layouts[scope]?.tabs ?? []).filter(
    (t) => t.kind === 'terminal' && t.surface !== 'vault',
  );
  const terminalOpen =
    !!tree &&
    groups(tree).some((g) =>
      g.tabs.some((t) => t === 'terminal' || t.startsWith('terminal:')),
    );
  const focused = tree
    ? groups(tree)
        .map((g) => g.active)
        .find((t) => t.startsWith('terminal:'))
        ?.slice(9)
    : undefined;
  const activeTerminal =
    tabs.find(
      (t) =>
        t.id ===
        store.layouts[scope]?.panes.find(
          (p) => p.id === store.layouts[scope]?.focusedPane,
        )?.activeId,
    )?.id ??
    tabs.find((t) => t.id === focused)?.id ??
    tabs.at(-1)?.id;
  const fileKeys = Object.keys(documents)
    .filter((k) => k.startsWith(scope + ':'))
    .map((k) => k.slice(scope.length + 1));
  const hideTerminals = () => {
    if (tree)
      for (const g of groups(tree))
        for (const p of g.tabs)
          if (p === 'terminal' || p.startsWith('terminal:'))
            dock.close(scope, p);
  };
  const toggleTerminals = () => {
    if (terminalOpen) hideTerminals();
    else if (tabs.length)
      for (const t of tabs) dock.open(scope, 'terminal:' + t.id, 'bottom');
    else onTerminal(project);
  };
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
        title: t('文件'),
        icon: Folder,
        content: () => (
          <ProjectExplorer
            project={project}
            onPreview={(file) => {
              const key = `file:${encodeURIComponent(file.path)}`;
              setDocuments((s) => ({ ...s, [`${scope}:${key}`]: file }));
              setActiveFile((s) => ({ ...s, [scope]: key }));
              setRightOpen((s) => ({ ...s, [scope]: true }));
            }}
          />
        ),
      };
    if (panel.startsWith('file:')) {
      const file = documents[`${scope}:${panel}`];
      let name = t('文件预览');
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
        title: tab ? t('终端 · {0}', tab.title) : t('终端'),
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
            <div className="quiet-empty">{t('此终端已关闭')}</div>
          ),
      };
    }
    return {
      title: t('终端'),
      icon: SquareTerminal,
      content: () => (
        <div className="quiet-empty">
          {desktop ? t('从环境区域打开终端') : t('终端需要桌面应用')}
        </div>
      ),
    };
  };
  const terminalPanel = (
    <>
      {terminalOpen && (
        <ResizeHandle
          axis="horizontal"
          value={preferences.workbenchTerminalHeight}
          reverse
          min={140}
          max={600}
          onChange={(workbenchTerminalHeight) =>
            preferences.set({ workbenchTerminalHeight })
          }
          measureSibling
          label={t('调整终端高度')}
        />
      )}
      <section
        className="workspace-terminal-panel"
        hidden={!terminalOpen}
        style={{ height: preferences.workbenchTerminalHeight }}
        aria-label={t('Workspace 终端')}
      >
        <div className="workspace-terminal-content">
          {tabs.map((tab) => (
            <div
              key={tab.id}
              className="workspace-terminal-instance"
              hidden={tab.id !== activeTerminal}
            >
              {describe('terminal:' + tab.id).content(
                visible && terminalOpen && tab.id === activeTerminal,
              )}
            </div>
          ))}
          {!tabs.length && (
            <div className="quiet-empty">{t('终端需要桌面应用')}</div>
          )}
        </div>
        <aside className="workspace-terminal-tabs">
          <header>
            <button
              className="icon-button"
              title={t('新建项目终端')}
              aria-label={t('新建项目终端')}
              disabled={!desktop}
              onClick={() => onTerminal(project)}
            >
              <Plus size={15} />
            </button>
            <Select
              label={t('选择终端类型')}
              value=""
              onChange={(value) => {
                if (value === 'local')
                  onLaunchTerminal({ type: 'local' }, 'Local');
                else if (value.startsWith('ssh:')) {
                  const h = inventory?.hosts.find(
                    (h) => h.id === value.slice(4),
                  );
                  if (h)
                    onLaunchTerminal({ type: 'ssh', hostId: h.id }, h.name);
                } else if (value.startsWith('wsl:'))
                  onLaunchTerminal(
                    { type: 'wsl', distribution: value.slice(4) },
                    value.slice(4),
                  );
              }}
              options={[
                { value: '', label: '⌄' },
                { value: 'local', label: 'Local' },
                ...(inventory?.hosts ?? []).map((h) => ({
                  value: 'ssh:' + h.id,
                  label: h.name,
                })),
                ...(environments?.wslDistributions ?? []).map((name) => ({
                  value: 'wsl:' + name,
                  label: 'WSL ' + name,
                })),
              ]}
            />
            <button
              className="icon-button"
              title={t('收起终端')}
              aria-label={t('收起终端')}
              onClick={hideTerminals}
            >
              <X size={13} />
            </button>
          </header>
          <div role="tablist" aria-orientation="vertical">
            {tabs.map((tab) => (
              <div
                className={
                  'workspace-terminal-tab ' +
                  (tab.id === activeTerminal ? 'active' : '')
                }
                key={tab.id}
              >
                <button
                  role="tab"
                  aria-selected={tab.id === activeTerminal}
                  onClick={() => {
                    store.activateTab(scope, tab.id);
                    dock.open(scope, 'terminal:' + tab.id, 'bottom');
                  }}
                >
                  <SquareTerminal size={13} />
                  <span>{tab.title}</span>
                </button>
                <button
                  className="icon-button"
                  aria-label={t('关闭 {0}', tab.title)}
                  onClick={() => {
                    disposeTerminal(tab.id);
                    store.closeTab(scope, tab.id);
                    dock.close(scope, 'terminal:' + tab.id);
                  }}
                >
                  <X size={12} />
                </button>
              </div>
            ))}
          </div>
        </aside>
      </section>
    </>
  );
  return (
    <div
      className="workbench-page"
      style={{ display: visible ? 'flex' : 'none' }}
    >
      <aside
        className="agent-sidebar"
        hidden={!sidebarVisible}
        style={{ width: Math.min(300, preferences.sidebarWidth) }}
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
          label={t('调整工具面板高度')}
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
          label={t('调整设备面板高度')}
          reverse
        />
        <EnvironmentPanel
          inventory={inventory}
          environments={environments}
          visible={visible}
        />
      </aside>
      {sidebarVisible && (
        <ResizeHandle
          value={Math.min(300, preferences.sidebarWidth)}
          max={300}
          onChange={(sidebarWidth) => preferences.set({ sidebarWidth })}
          measureSibling
          label={t('调整项目侧栏宽度')}
        />
      )}
      <main className="workspace-main">
        <div className="workspace-actions">
          <button
            className="icon-button"
            title={sidebarVisible ? t('收起项目') : t('展开项目')}
            aria-label={t('切换项目侧栏')}
            onClick={() =>
              preferences.set({ workbenchSidebar: !sidebarVisible })
            }
          >
            <PanelLeft size={16} />
          </button>
          <span />
          <button
            className="icon-button"
            title={t('文件')}
            aria-label={t('切换文件面板')}
            aria-pressed={!!rightOpen[scope]}
            onClick={() => setRightOpen((s) => ({ ...s, [scope]: !s[scope] }))}
          >
            <FolderOpen size={16} />
          </button>
          <button
            className="icon-button"
            title={t('终端')}
            aria-label={t('切换终端面板')}
            aria-pressed={terminalOpen}
            onClick={toggleTerminals}
          >
            <PanelBottom size={16} />
          </button>
        </div>
        <div className="workspace-content">
          <section className="workspace-chat-column">
            <ChatPanel
              scope={scope}
              project={project}
              onSelect={onSelectProject}
            />
            {!preferences.terminalWide && terminalPanel}
          </section>
          {rightOpen[scope] && (
            <>
              <ResizeHandle
                value={preferences.workbenchRightWidth}
                onChange={(workbenchRightWidth) =>
                  preferences.set({ workbenchRightWidth })
                }
                min={240}
                max={600}
                reverse
                measureSibling
                label={t('调整文件面板宽度')}
              />
              <aside
                className="workspace-auxiliary"
                style={{ width: preferences.workbenchRightWidth }}
                aria-label={t('项目文件面板')}
              >
                <header>
                  <button
                    className="icon-button"
                    title={t('资源管理器')}
                    onClick={() =>
                      setActiveFile((s) => ({ ...s, [scope]: '' }))
                    }
                  >
                    <ArrowLeft size={14} />
                  </button>
                  <span>
                    {activeFile[scope] ? t('文件预览') : t('资源管理器')}
                  </span>
                  <button
                    className="icon-button"
                    aria-label={t('收起文件面板')}
                    onClick={() =>
                      setRightOpen((s) => ({ ...s, [scope]: false }))
                    }
                  >
                    <X size={14} />
                  </button>
                </header>
                {fileKeys.length > 0 && (
                  <div className="workspace-file-tabs">
                    {fileKeys.map((key) => (
                      <button
                        key={key}
                        className={activeFile[scope] === key ? 'active' : ''}
                        onClick={() =>
                          setActiveFile((s) => ({ ...s, [scope]: key }))
                        }
                      >
                        {describe(key).title}
                      </button>
                    ))}
                  </div>
                )}
                <div className="workspace-file-content">
                  {describe(activeFile[scope] || 'files').content(true)}
                </div>
              </aside>
            </>
          )}
        </div>
        {preferences.terminalWide && terminalPanel}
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
    <div className="agent-chat project-chat" aria-label={t('当前 Agent 会话')}>
      {chat && (
        <header className="current-session-heading">
          <MessageSquare size={14} />
          <span>{chat.title}</span>
          <small>{t('已保存草稿')}</small>
        </header>
      )}
      <div className="chat-transcript">
        <div className="new-session-label">
          <span className="welcome-agent-mark">
            <MessageSquare size={25} strokeWidth={1.3} />
          </span>
          <h1>
            {chat
              ? t('继续整理这项任务')
              : project
                ? t('在项目中开始新的任务')
                : t('从一个项目开始')}
          </h1>
          <p>
            {chat
              ? t('Provider 接入后可开始对话。')
              : project
                ? project.name
                : t('从左侧添加或选择项目')}
          </p>
        </div>
      </div>
      <div className="agent-composer-area">
        <div className="agent-composer">
          <textarea
            aria-label={t('Agent 对话草稿')}
            placeholder={t('描述你想完成的任务…')}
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
              title={project?.directory ?? t('选择项目')}
            >
              <Folder size={12} />
              <select
                aria-label={t('会话工作区')}
                value={project?.id ?? ''}
                onChange={(e) => {
                  if (e.target.value) onSelect(e.target.value);
                }}
              >
                <option value="" disabled>
                  {t('选择项目')}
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
              title={t(
                '尚无已接入的 Provider；模型、运行模式与权限选项将在 Provider 提供能力后显示。',
              )}
            >
              <option>{t('Provider 未连接')}</option>
            </select>
            <button disabled aria-label={t('发送（Provider 未连接）')}>
              <ArrowUp size={15} />
            </button>
          </div>
        </div>
        <div className="composer-path">
          <span>{project?.directory ?? t('未关联项目')}</span>
          <span className="draft-indicator">
            {chat ? t('已保存草稿') : t('新会话草稿')}
          </span>
        </div>
      </div>
    </div>
  );
}
