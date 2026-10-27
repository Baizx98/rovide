import { useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronRight,
  Columns2,
  FileText,
  Folder,
  FolderOpen,
  KeyRound,
  Maximize2,
  MessageSquare,
  MoreHorizontal,
  PanelLeft,
  Plus,
  Rows2,
  Server,
  SquareTerminal,
  X,
  type LucideIcon,
} from 'lucide-react';
import { HostManager } from './components/HostManager';
import { Modal } from './components/Modal';
import { TerminalView } from './components/TerminalView';
import { FilePreview } from './components/FilePreview';
import { Button } from './components/ui/button';
import {
  backend,
  desktop,
  type Host,
  type HostInventory,
  type TerminalRequest,
} from './lib/backend';
import { GLOBAL, useAppStore, type Layout, type WorkTab } from './lib/store';
import {
  disposeTerminal,
  queueTerminal,
  useTerminalStatus,
} from './lib/terminal-runtime';
import type { Workspace } from './lib/workspace';
import '@xterm/xterm/css/xterm.css';

type Page = 'hosts' | 'keys' | 'project';
const tabIcons: Record<WorkTab['kind'], LucideIcon> = {
  agent: MessageSquare,
  terminal: SquareTerminal,
  files: FileText,
  monitor: Activity,
};
const getPage = (): Page =>
  location.hash === '#keys'
    ? 'keys'
    : location.hash === '#project'
      ? 'project'
      : 'hosts';
export default function App() {
  const store = useAppStore();
  const sessions = useTerminalStatus((s) => s.sessions);
  const [page, setPage] = useState<Page>(getPage);
  const [collapsed, setCollapsed] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set(store.activeId ? [store.activeId] : []),
  );
  const [inventory, setInventory] = useState<HostInventory>();
  const [hostError, setHostError] = useState('');
  const [projectDialog, setProjectDialog] = useState<{
    project?: Workspace;
  } | null>(null);
  const [projectMenu, setProjectMenu] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [closing, setClosing] = useState<{
    scope: string;
    tab: WorkTab;
  } | null>(null);
  const scope = store.activeId ?? GLOBAL;
  const project = store.workspaces.find((w) => w.id === scope);
  const layout = store.layouts[scope];
  const refresh = async () => {
    if (!desktop) return;
    setHostError('');
    try {
      setInventory(await backend.hosts());
    } catch (e) {
      setHostError(String(e));
    }
  };
  useEffect(() => {
    void refresh();
  }, []);
  useEffect(() => {
    store.ensureLayout(scope);
  }, [scope, store.ensureLayout]);
  useEffect(() => {
    const onHash = () => setPage(getPage());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const navigate = (next: Page) => {
    setPage(next);
    location.hash = next;
  };
  const selectProject = (id: string) => {
    store.selectWorkspace(id);
    setExpanded((s) => new Set([...s, id]));
    navigate('project');
  };
  const selectTab = (id: string, tab: WorkTab) => {
    store.selectWorkspace(id === GLOBAL ? null : id);
    store.activateTab(id, tab.id);
    if (id !== GLOBAL) setExpanded((s) => new Set([...s, id]));
    navigate('project');
  };
  const hostFor = (tab: WorkTab, id = scope) => {
    const p = store.workspaces.find((w) => w.id === id);
    return inventory?.hosts.find((h) => h.id === (tab.hostId ?? p?.hostId));
  };
  const newTerminal = (id: string) => {
    const p = store.workspaces.find((w) => w.id === id);
    if (!p?.hostId) {
      if (p) setProjectDialog({ project: p });
      return;
    }
    const tabId = store.openTab(id, 'terminal', {
      title: p.name,
      hostId: p.hostId,
      directory: p.directory,
    });
    queueTerminal(tabId, {
      type: 'ssh',
      hostId: p.hostId,
      directory: p.directory,
    });
    selectProject(id);
  };
  const launch = (request: TerminalRequest, title: string, host?: Host) => {
    const id =
      request.type === 'ssh' && project?.hostId === request.hostId
        ? scope
        : GLOBAL;
    const directory = id === GLOBAL ? undefined : project?.directory;
    store.selectWorkspace(id === GLOBAL ? null : id);
    const tabId = store.openTab(id, 'terminal', {
      title,
      hostId: host?.id,
      directory,
    });
    queueTerminal(
      tabId,
      request.type === 'ssh' ? { ...request, directory } : request,
    );
    navigate('project');
  };
  const newChat = (id: string) => {
    store.newConversation(id);
    selectProject(id);
  };
  const closeTab = (id: string, tab: WorkTab) => {
    if (
      ['connecting', 'connected', 'running'].includes(sessions[tab.id]?.status)
    ) {
      setClosing({ scope: id, tab });
      return;
    }
    disposeTerminal(tab.id);
    store.closeTab(id, tab.id);
  };
  const activeTab = layout?.panes.find(
    (p) => p.id === layout.focusedPane,
  )?.activeId;
  const allTabs = Object.entries(store.layouts).flatMap(([id, l]) =>
    l.tabs.map((tab) => ({ scope: id, tab })),
  );
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key === 'w' &&
        page === 'project' &&
        activeTab
      ) {
        e.preventDefault();
        const tab = layout?.tabs.find((t) => t.id === activeTab);
        if (tab) closeTab(scope, tab);
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        e.key.toLowerCase() === 't'
      ) {
        e.preventDefault();
        newTerminal(scope);
      }
    };
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, [activeTab, scope, page, layout, sessions]);

  return (
    <div className={`app ${collapsed ? 'sidebar-collapsed' : ''}`}>
      <header className="window-tabs">
        <div className="app-brand">
          <span className="brand-mark">r</span>
          {!collapsed && <span>rovide</span>}
          <button
            className="icon-button"
            title="切换侧栏"
            aria-label="切换侧栏"
            onClick={() => setCollapsed(!collapsed)}
          >
            <PanelLeft size={16} />
          </button>
        </div>
        <div className="global-tabs" role="tablist" aria-label="打开的标签">
          <button
            role="tab"
            aria-selected={page === 'hosts'}
            className={`library-tab ${page === 'hosts' ? 'active' : ''}`}
            onClick={() => navigate('hosts')}
          >
            <Server size={15} />
            主机
          </button>
          <button
            role="tab"
            aria-selected={page === 'keys'}
            className={`library-tab ${page === 'keys' ? 'active' : ''}`}
            onClick={() => navigate('keys')}
          >
            <KeyRound size={15} />
            密钥
          </button>
          {allTabs.map(({ scope: id, tab }) => {
            const Icon = tabIcons[tab.kind];
            const selected =
              page === 'project' && id === scope && activeTab === tab.id;
            return (
              <div
                className={`top-tab ${selected ? 'active' : ''}`}
                key={tab.id}
                draggable
                onDragStart={(e) =>
                  e.dataTransfer.setData(
                    'text/rovide-tab',
                    JSON.stringify({ scope: id, id: tab.id }),
                  )
                }
              >
                <button
                  role="tab"
                  aria-selected={selected}
                  title={`${store.workspaces.find((w) => w.id === id)?.name ?? '独立会话'} · ${tab.title}`}
                  onClick={() => selectTab(id, tab)}
                >
                  <Icon size={14} />
                  <span>{tab.title}</span>
                  {sessions[tab.id]?.status === 'connected' && (
                    <i className="online-dot" />
                  )}
                </button>
                <button
                  className="tab-close"
                  aria-label={`关闭 ${tab.title}`}
                  onClick={() => closeTab(id, tab)}
                >
                  <X size={12} />
                </button>
              </div>
            );
          })}
        </div>
        {page === 'project' && layout && layout.tabs.length > 1 && (
          <div className="layout-actions">
            <button
              className="icon-button"
              title="左右分屏"
              aria-label="左右分屏"
              onClick={() =>
                activeTab && store.splitTab(scope, activeTab, 'horizontal')
              }
            >
              <Columns2 size={15} />
            </button>
            <button
              className="icon-button"
              title="上下分屏"
              aria-label="上下分屏"
              onClick={() =>
                activeTab && store.splitTab(scope, activeTab, 'vertical')
              }
            >
              <Rows2 size={15} />
            </button>
            {layout.panes.length > 1 && (
              <button
                className="icon-button"
                title="合并分屏"
                aria-label="合并分屏"
                onClick={() => store.mergePanes(scope)}
              >
                <Maximize2 size={15} />
              </button>
            )}
          </div>
        )}
      </header>
      <div className="app-body">
        <aside className="project-sidebar" aria-label="项目与会话">
          <div className="sidebar-section-heading">
            <span>项目</span>
            <button
              className="icon-button"
              title="新建项目"
              aria-label="新建项目"
              onClick={() => setProjectDialog({})}
            >
              <Plus size={16} />
            </button>
          </div>
          <div className="project-history">
            {!store.workspaces.length && (
              <div className="sidebar-empty">暂无项目</div>
            )}
            {store.workspaces.map((p) => {
              const open = expanded.has(p.id);
              const l = store.layouts[p.id];
              const chats = store.conversations[p.id] ?? [];
              return (
                <div className="project-entry" key={p.id}>
                  <div
                    className={`project-row ${page === 'project' && scope === p.id ? 'selected' : ''}`}
                  >
                    <button
                      className="project-chevron"
                      aria-label={`${open ? '收起' : '展开'} ${p.name}`}
                      onClick={() =>
                        setExpanded((s) => {
                          const next = new Set(s);
                          if (next.has(p.id)) next.delete(p.id);
                          else next.add(p.id);
                          return next;
                        })
                      }
                    >
                      {open ? (
                        <ChevronDown size={12} />
                      ) : (
                        <ChevronRight size={12} />
                      )}
                    </button>
                    <button
                      className="project-name"
                      onClick={() => selectProject(p.id)}
                    >
                      <Folder size={15} />
                      <span>{p.name}</span>
                    </button>
                    <button
                      className="row-more icon-button"
                      aria-label={`项目设置 ${p.name}`}
                      onClick={() =>
                        setProjectMenu(projectMenu === p.id ? null : p.id)
                      }
                    >
                      <MoreHorizontal size={14} />
                    </button>
                    {projectMenu === p.id && (
                      <>
                        <button
                          className="menu-dismiss"
                          aria-label="关闭项目菜单"
                          onClick={() => setProjectMenu(null)}
                        />
                        <div className="project-menu">
                          <button
                            onClick={() => {
                              setProjectDialog({ project: p });
                              setProjectMenu(null);
                            }}
                          >
                            项目设置
                          </button>
                          <button
                            className="danger"
                            onClick={() => {
                              setRemoving(p.id);
                              setProjectMenu(null);
                            }}
                          >
                            移除项目
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                  {open && (
                    <div className="project-children">
                      <button
                        className="project-file-link"
                        onClick={() => {
                          const id = store.openTab(p.id, 'files');
                          selectTab(
                            p.id,
                            store.layouts[p.id]?.tabs.find(
                              (t) => t.id === id,
                            ) ??
                              useAppStore
                                .getState()
                                .layouts[p.id].tabs.find((t) => t.id === id)!,
                          );
                        }}
                      >
                        <FileText size={14} />
                        文件
                      </button>
                      <div className="child-heading">
                        <span>对话</span>
                        <button
                          className="icon-button"
                          title="新对话"
                          aria-label={`在 ${p.name} 新建对话`}
                          onClick={() => newChat(p.id)}
                        >
                          <Plus size={13} />
                        </button>
                      </div>
                      {chats.map((c) => (
                        <div
                          className={`history-row ${page === 'project' && scope === p.id && l?.tabs.find((t) => t.id === activeTab)?.conversationId === c.id ? 'selected' : ''}`}
                          key={c.id}
                        >
                          <button
                            onClick={() => {
                              store.openConversation(p.id, c.id);
                              selectProject(p.id);
                            }}
                          >
                            <MessageSquare size={13} />
                            <span>{c.title}</span>
                          </button>
                          <button
                            className="history-remove"
                            aria-label={`删除对话 ${c.title}`}
                            onClick={() => store.removeConversation(p.id, c.id)}
                          >
                            <X size={11} />
                          </button>
                        </div>
                      ))}
                      <div className="child-heading">
                        <span>终端</span>
                        <button
                          className="icon-button"
                          title="打开项目终端"
                          aria-label={`在 ${p.name} 打开终端`}
                          disabled={!desktop}
                          onClick={() => newTerminal(p.id)}
                        >
                          <Plus size={13} />
                        </button>
                      </div>
                      {l?.tabs
                        .filter((t) => t.kind === 'terminal')
                        .map((t) => (
                          <button
                            className={`terminal-history ${page === 'project' && scope === p.id && t.id === activeTab ? 'selected' : ''}`}
                            key={t.id}
                            onClick={() => selectTab(p.id, t)}
                          >
                            <SquareTerminal size={13} />
                            <span>{t.title}</span>
                            {sessions[t.id]?.status === 'connected' && (
                              <i className="online-dot" />
                            )}
                          </button>
                        ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {store.layouts[GLOBAL]?.tabs.length > 0 && (
            <div className="independent-sessions">
              <div className="sidebar-section-heading">连接</div>
              {store.layouts[GLOBAL].tabs.map((t) => (
                <button
                  className={`terminal-history ${page === 'project' && scope === GLOBAL && t.id === activeTab ? 'selected' : ''}`}
                  key={t.id}
                  onClick={() => selectTab(GLOBAL, t)}
                >
                  <SquareTerminal size={14} />
                  <span>{t.title}</span>
                  {sessions[t.id]?.status === 'connected' && (
                    <i className="online-dot" />
                  )}
                </button>
              ))}
            </div>
          )}
        </aside>
        <main className="content-area">
          {page !== 'project' && (
            <HostManager
              section={page}
              inventory={inventory}
              error={hostError}
              refresh={refresh}
              onLaunch={launch}
            />
          )}{' '}
          {Object.entries(store.layouts).map(([id, l]) => (
            <Canvas
              key={id}
              scope={id}
              layout={l}
              visible={page === 'project' && scope === id}
              project={store.workspaces.find((w) => w.id === id)}
              hostFor={(tab) => hostFor(tab, id)}
            />
          ))}
        </main>
      </div>
      <ProjectDialog
        data={projectDialog}
        hosts={inventory?.hosts ?? []}
        onClose={() => setProjectDialog(null)}
        onDone={(id) => selectProject(id)}
      />
      <Modal
        title="移除项目？"
        description="将移除此项目的本机记录，并关闭相关终端。远程文件不受影响。"
        open={!!removing}
        onClose={() => setRemoving(null)}
      >
        <div className="dialog-actions">
          <Button variant="outline" onClick={() => setRemoving(null)}>
            取消
          </Button>
          <Button
            onClick={() => {
              if (removing) {
                store.layouts[removing]?.tabs.forEach((t) =>
                  disposeTerminal(t.id),
                );
                store.removeWorkspace(removing);
              }
              setRemoving(null);
              if (!useAppStore.getState().activeId) navigate('hosts');
            }}
          >
            移除
          </Button>
        </div>
      </Modal>
      <Modal
        title="关闭终端？"
        description="SSH 连接将断开。远端 tmux 会话会继续保留。"
        open={!!closing}
        onClose={() => setClosing(null)}
      >
        <div className="dialog-actions">
          <Button variant="outline" onClick={() => setClosing(null)}>
            取消
          </Button>
          <Button
            onClick={() => {
              if (closing) {
                disposeTerminal(closing.tab.id);
                store.closeTab(closing.scope, closing.tab.id);
              }
              setClosing(null);
            }}
          >
            关闭终端
          </Button>
        </div>
      </Modal>
    </div>
  );
}

function Canvas({
  scope,
  layout,
  visible,
  project,
  hostFor,
}: {
  scope: string;
  layout: Layout;
  visible: boolean;
  project?: Workspace;
  hostFor: (tab: WorkTab) => Host | undefined;
}) {
  const store = useAppStore();
  const [ratio, setRatio] = useState(50);
  const resize = (element: HTMLDivElement) => {
    const parent = element.parentElement!.getBoundingClientRect();
    const move = (e: PointerEvent) =>
      setRatio(
        Math.max(
          20,
          Math.min(
            80,
            (layout.direction === 'horizontal'
              ? (e.clientX - parent.left) / parent.width
              : (e.clientY - parent.top) / parent.height) * 100,
          ),
        ),
      );
    const end = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end, { once: true });
  };
  return (
    <div
      className={`canvas ${layout.direction}`}
      style={{ display: visible ? 'flex' : 'none' }}
    >
      {layout.panes.map((pane, index) => (
        <div
          className="pane-wrap"
          key={pane.id}
          style={{
            flexBasis:
              layout.panes.length === 1
                ? '100%'
                : `${index === 0 ? ratio : 100 - ratio}%`,
          }}
        >
          {index > 0 && (
            <div
              className="pane-divider"
              role="separator"
              aria-label="调整分屏"
              aria-orientation={
                layout.direction === 'horizontal' ? 'vertical' : 'horizontal'
              }
              aria-valuenow={ratio}
              tabIndex={0}
              onPointerDown={(e) => {
                e.preventDefault();
                resize(e.currentTarget);
              }}
              onKeyDown={(e) => {
                if (e.key.startsWith('Arrow')) {
                  e.preventDefault();
                  setRatio((r) =>
                    Math.max(
                      20,
                      Math.min(
                        80,
                        r + (['ArrowLeft', 'ArrowUp'].includes(e.key) ? -5 : 5),
                      ),
                    ),
                  );
                }
              }}
            />
          )}
          <section
            className={`content-pane ${pane.id === layout.focusedPane ? 'focused' : ''}`}
            onFocusCapture={() =>
              pane.id !== layout.focusedPane && store.focusPane(scope, pane.id)
            }
            onPointerDown={() =>
              pane.id !== layout.focusedPane && store.focusPane(scope, pane.id)
            }
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              try {
                const value = JSON.parse(
                  e.dataTransfer.getData('text/rovide-tab'),
                );
                if (value.scope === scope)
                  store.moveTab(scope, value.id, pane.id);
              } catch {
                /* Unrelated drag payload. */
              }
            }}
          >
            {layout.panes.length > 1 && (
              <div className="split-pane-title">
                {layout.tabs.find((t) => t.id === pane.activeId)?.title}
              </div>
            )}
            {pane.tabIds.map((id) => {
              const tab = layout.tabs.find((t) => t.id === id)!;
              const h = hostFor(tab);
              return (
                <div
                  className="content-panel"
                  hidden={pane.activeId !== id}
                  key={id}
                >
                  {tab.kind === 'terminal' ? (
                    <TerminalView
                      tab={{
                        ...tab,
                        directory: tab.directory ?? project?.directory,
                      }}
                      host={h}
                      visible={visible && pane.activeId === id}
                      onBind={(hostId) =>
                        store.updateTab(scope, id, {
                          hostId,
                          directory: project?.directory,
                        })
                      }
                    />
                  ) : tab.kind === 'agent' ? (
                    <ChatView scope={scope} tab={tab} />
                  ) : tab.kind === 'files' ? (
                    <FilePreview hostId={h?.id} root={project?.directory} />
                  ) : (
                    <div className="quiet-empty">监控尚未接入</div>
                  )}
                </div>
              );
            })}
            {!pane.tabIds.length && (
              <div className="project-overview">
                {project && (
                  <>
                    <FolderOpen size={25} strokeWidth={1.3} />
                    <h1>{project.name}</h1>
                    <code>{project.directory}</code>
                  </>
                )}
              </div>
            )}
          </section>
        </div>
      ))}
    </div>
  );
}
function ChatView({ scope, tab }: { scope: string; tab: WorkTab }) {
  const store = useAppStore();
  const chat = store.conversations[scope]?.find(
    (c) => c.id === tab.conversationId,
  );
  return (
    <div className="chat-view">
      <div className="chat-model">
        <span>Codex</span>
        <ChevronDown size={12} />
      </div>
      <div className="chat-messages" />
      <div className="chat-input-area">
        <div className="chat-input">
          <textarea
            aria-label="对话草稿"
            placeholder="输入消息"
            value={chat?.draft ?? ''}
            maxLength={65536}
            onChange={(e) =>
              tab.conversationId &&
              store.saveDraft(scope, tab.conversationId, e.target.value)
            }
          />
          <div className="chat-input-footer">
            <span>Agent 尚未接入 · 草稿保存在本机</span>
            <button disabled aria-label="发送（Agent 尚未接入）">
              <ChevronRight size={18} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function ProjectDialog({
  data,
  hosts,
  onClose,
  onDone,
}: {
  data: { project?: Workspace } | null;
  hosts: Host[];
  onClose: () => void;
  onDone: (id: string) => void;
}) {
  const [name, setName] = useState('');
  const [hostId, setHostId] = useState('');
  const [directory, setDirectory] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (data) {
      setName(data.project?.name ?? '');
      setHostId(data.project?.hostId ?? hosts[0]?.id ?? '');
      setDirectory(data.project?.directory ?? '');
      setError('');
    }
  }, [data]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const h = hosts.find((h) => h.id === hostId);
    if (!h) {
      setError('请选择 SSH 主机。');
      return;
    }
    const input = {
      name,
      hostId,
      host: h.target,
      username: h.username ?? 'default',
      port: String(h.port ?? 22),
      directory,
    };
    try {
      if (data?.project)
        useAppStore.getState().updateWorkspace(data.project.id, input);
      else useAppStore.getState().addWorkspace(input);
      const id = data?.project?.id ?? useAppStore.getState().activeId!;
      onClose();
      onDone(id);
    } catch (e) {
      setError(String(e));
    }
  };
  return (
    <Modal
      title={data?.project ? '项目设置' : '新建项目'}
      description=""
      open={!!data}
      onClose={onClose}
    >
      <form onSubmit={submit}>
        <label className="form-field">
          名称
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="off"
          />
        </label>
        <label className="form-field">
          主机
          <select
            required
            value={hostId}
            onChange={(e) => setHostId(e.target.value)}
          >
            <option value="" disabled>
              选择主机
            </option>
            {hosts.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
          </select>
        </label>
        <label className="form-field">
          项目目录
          <input
            required
            value={directory}
            onChange={(e) => setDirectory(e.target.value)}
            placeholder="/home/user/project"
          />
        </label>
        {!hosts.length && (
          <p className="form-note">先在「主机」标签中添加主机。</p>
        )}
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <Button type="button" variant="outline" onClick={onClose}>
            取消
          </Button>
          <Button type="submit" disabled={!hosts.length}>
            保存
          </Button>
        </div>
      </form>
    </Modal>
  );
}
