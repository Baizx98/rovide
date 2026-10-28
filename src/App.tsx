import { useCallback, useEffect, useState } from 'react';
import {
  Columns2,
  Folder,
  MessageSquare,
  PanelBottom,
  PanelLeft,
  PanelRight,
  RotateCcw,
  Server,
} from 'lucide-react';
import { Workbench } from './components/Workbench';
import { Vault } from './components/Vault';
import {
  ProjectDialog,
  type ProjectDialogData,
} from './components/ProjectDialog';
import { type EnvironmentInventory } from './components/EnvironmentPanel';
import {
  backend,
  desktop,
  type Host,
  type HostInventory,
  type TerminalRequest,
} from './lib/backend';
import { GLOBAL, useAppStore } from './lib/store';
import { useDockStore } from './lib/dock-store';
import { groups, panelGroup } from './lib/dock';
import { queueTerminal, useTerminalStatus } from './lib/terminal-runtime';
import type { Workspace } from './lib/workspace';
import '@xterm/xterm/css/xterm.css';

type RootPage = 'workbench' | 'vault';
function currentPage(): RootPage {
  return ['#vault', '#hosts', '#keys', '#terminal'].includes(location.hash)
    ? 'vault'
    : 'workbench';
}
export default function App() {
  const store = useAppStore();
  const dock = useDockStore();
  const statuses = useTerminalStatus((s) => s.sessions);
  const scope = store.activeId ?? GLOBAL;
  const project = store.workspaces.find((p) => p.id === scope);
  const tree = dock.layouts[scope];
  const [page, setPage] = useState<RootPage>(currentPage);
  const [sidebar, setSidebar] = useState(true);
  const [inventory, setInventory] = useState<HostInventory>();
  const [environments, setEnvironments] = useState<EnvironmentInventory>();
  const [hostError, setHostError] = useState('');
  const [projectDialog, setProjectDialog] = useState<ProjectDialogData | null>(
    null,
  );
  const [layoutMenu, setLayoutMenu] = useState(false);
  const refresh = useCallback(async () => {
    if (!desktop) return;
    setHostError('');
    try {
      setInventory(await backend.hosts());
    } catch (e) {
      setHostError(String(e));
    }
  }, []);
  useEffect(() => {
    void refresh();
    if (desktop)
      void backend
        .environments()
        .then(setEnvironments)
        .catch(() => {});
  }, [refresh]);
  useEffect(() => {
    dock.ensure(scope);
  }, [scope, dock.ensure]);
  const navigate = (next: RootPage) => {
    setPage(next);
    location.hash = next;
    setLayoutMenu(false);
  };
  useEffect(() => {
    const update = () => setPage(currentPage());
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && ['1', '2'].includes(e.key)) {
        e.preventDefault();
        navigate(e.key === '1' ? 'workbench' : 'vault');
      }
    };
    window.addEventListener('hashchange', update);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('hashchange', update);
      window.removeEventListener('keydown', key);
    };
  }, []);
  const selectProject = (id: string) => {
    store.selectWorkspace(id);
    dock.ensure(id);
  };
  const addProject = (kind: 'ssh' | 'local' | 'wsl', distribution?: string) =>
    setProjectDialog({ kind, distribution });
  const launchVault = (
    request: TerminalRequest,
    title: string,
    host?: Host,
  ) => {
    const id = store.openTab(GLOBAL, 'terminal', {
      title,
      hostId: host?.id,
      environmentKind:
        request.type === 'local'
          ? 'local'
          : request.type === 'wsl'
            ? 'wsl'
            : request.type === 'ssh'
              ? 'ssh'
              : undefined,
      directory: 'directory' in request ? request.directory : undefined,
    });
    queueTerminal(id, request);
    return id;
  };
  const openTerminal = (target?: Workspace) => {
    const workspace = target ?? project;
    const owner = workspace?.id ?? GLOBAL;
    if (workspace && (workspace.kind ?? 'ssh') === 'ssh' && !workspace.hostId) {
      setProjectDialog({ project: workspace });
      return;
    }
    const kind = workspace?.kind ?? (workspace ? 'ssh' : 'local');
    const request: TerminalRequest =
      kind === 'ssh'
        ? {
            type: 'ssh',
            hostId: workspace!.hostId!,
            directory: workspace!.directory,
          }
        : kind === 'wsl'
          ? {
              type: 'wsl',
              distribution: workspace!.distribution!,
              directory: workspace!.directory,
            }
          : {
              type: 'local',
              directory: workspace?.directory ?? environments?.localHome,
            };
    const id = store.openTab(owner, 'terminal', {
      title: workspace?.name ?? 'PowerShell',
      hostId: workspace?.hostId,
      environmentKind: kind,
      directory: workspace?.directory ?? environments?.localHome,
      distribution: workspace?.distribution,
    });
    queueTerminal(id, request);
    if (target) selectProject(target.id);
    dock.open(owner, `terminal:${id}`, 'bottom');
  };
  const connectHost = (host: Host) => {
    const directory =
      project?.hostId === host.id ? project.directory : undefined;
    const id = store.openTab(scope, 'terminal', {
      title: host.name,
      hostId: host.id,
      environmentKind: 'ssh',
      directory,
    });
    queueTerminal(id, { type: 'ssh', hostId: host.id, directory });
    dock.open(scope, `terminal:${id}`, 'bottom');
  };
  const toggleFiles = () => {
    if (!tree) return;
    if (panelGroup(tree, 'files')) dock.close(scope, 'files');
    else dock.open(scope, 'files', 'right');
  };
  const hasTerminal =
    tree &&
    groups(tree).some((g) =>
      g.tabs.some((t) => t === 'terminal' || t.startsWith('terminal:')),
    );
  const toggleTerminal = () => {
    if (tree && hasTerminal) {
      for (const g of groups(tree))
        for (const p of g.tabs)
          if (p === 'terminal' || p.startsWith('terminal:'))
            dock.close(scope, p);
      return;
    }
    if (!desktop) {
      dock.open(scope, 'terminal', 'bottom');
      return;
    }
    const last = store.layouts[scope]?.tabs
      .filter((t) => t.kind === 'terminal')
      .at(-1);
    if (last) dock.open(scope, `terminal:${last.id}`, 'bottom');
    else openTerminal();
  };
  const online = new Set(
    Object.values(statuses)
      .filter(
        (s) => s.operation === 'ssh' && s.status === 'connected' && s.hostId,
      )
      .map((s) => s.hostId),
  ).size;
  return (
    <div className={`rovide-app ${page}`}>
      <header className="application-bar">
        <div className="application-brand">
          <span className="product-mark">
            <svg viewBox="0 0 24 24" fill="none">
              <path
                d="M6 18V6h7a4 4 0 0 1 0 8h-3l7 4"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <span>rovide</span>
        </div>
        <div
          className="page-switcher"
          role="tablist"
          aria-label="固定页面"
          data-page={page}
        >
          <span className="page-switch-indicator" />
          <button
            role="tab"
            aria-selected={page === 'workbench'}
            title="Agent 工作台 · Ctrl+1"
            onClick={() => navigate('workbench')}
          >
            <MessageSquare size={14} />
            <span>Agent 工作台</span>
          </button>
          <button
            role="tab"
            aria-selected={page === 'vault'}
            title="SSH Vault · Ctrl+2"
            onClick={() => navigate('vault')}
          >
            <Server size={14} />
            <span>SSH Vault</span>
          </button>
        </div>
        <div className="application-actions">
          {online > 0 && (
            <span className="global-connection-count" title="已连接 SSH 主机">
              <i className="state-dot online" />
              {online}
            </span>
          )}
          {page === 'workbench' && (
            <>
              <button
                className={`icon-button ${sidebar ? 'enabled' : ''}`}
                aria-label="切换项目侧栏"
                title="项目与会话"
                onClick={() => setSidebar(!sidebar)}
              >
                <PanelLeft size={16} />
              </button>
              <button
                className={`icon-button ${hasTerminal ? 'enabled' : ''}`}
                aria-label="切换底部终端"
                title="底部终端"
                onClick={toggleTerminal}
              >
                <PanelBottom size={16} />
              </button>
              <button
                className={`icon-button ${tree && panelGroup(tree, 'files') ? 'enabled' : ''}`}
                aria-label="切换文件管理器"
                title="文件管理器"
                onClick={toggleFiles}
              >
                <PanelRight size={16} />
              </button>
              <div className="layout-control">
                <button
                  className="icon-button"
                  title="布局"
                  aria-label="布局选项"
                  aria-expanded={layoutMenu}
                  onClick={() => setLayoutMenu(!layoutMenu)}
                >
                  <Columns2 size={15} />
                </button>
                {layoutMenu && (
                  <>
                    <button
                      className="menu-dismiss"
                      aria-label="关闭布局菜单"
                      onClick={() => setLayoutMenu(false)}
                    />
                    <div className="layout-menu">
                      <button
                        onClick={() => {
                          dock.reset(scope);
                          setSidebar(true);
                          setLayoutMenu(false);
                        }}
                      >
                        <RotateCcw size={13} />
                        恢复默认布局
                      </button>
                      <span>拖动面板标签到任意边缘即可拆分</span>
                    </div>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </header>
      <div className="application-pages">
        <Workbench
          visible={page === 'workbench'}
          sidebarVisible={sidebar}
          inventory={inventory}
          environments={environments}
          onSelectProject={selectProject}
          onAddProject={addProject}
          onEditProject={(project) => setProjectDialog({ project })}
          onConnect={connectHost}
          onTerminal={openTerminal}
        />
        <Vault
          visible={page === 'vault'}
          inventory={inventory}
          error={hostError}
          refresh={refresh}
          onLaunch={launchVault}
        />
      </div>
      <ProjectDialog
        data={projectDialog}
        hosts={inventory?.hosts ?? []}
        environments={environments}
        onClose={() => setProjectDialog(null)}
        onDone={selectProject}
      />
      {hostError && page === 'workbench' && (
        <div className="app-notice" role="alert">
          <Folder size={12} />
          {hostError}
        </div>
      )}
    </div>
  );
}
