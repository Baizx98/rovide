import { t } from './lib/i18n';
import { resolveInterfaceStyle } from './lib/ui-appearance';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { VAULT_TERMINALS, terminalSurface } from './lib/terminal-surface';
import { panels } from './lib/vault-tabs';
import { removePanel } from './lib/dock';
import {
  AppMenu,
  WindowControls,
  SettingsDialog,
  StatusBar,
} from './components/Chrome';
import { usePreferences } from './lib/ui-store';
import { useCallback, useEffect, useState } from 'react';
import { Folder, MessageSquare, Server, Settings2 } from 'lucide-react';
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
import { groups } from './lib/dock';
import { queueTerminal } from './lib/terminal-runtime';
import type { Workspace } from './lib/workspace';
import '@xterm/xterm/css/xterm.css';

type RootPage = 'workbench' | 'vault';
function currentPage(): RootPage {
  return ['#vault', '#hosts', '#keys', '#terminal'].includes(location.hash)
    ? 'vault'
    : 'workbench';
}
export default function App() {
  const [vaultTopbar, setVaultTopbar] = useState<HTMLDivElement | null>(null);
  const [vaultMenu, setVaultMenu] = useState<HTMLSpanElement | null>(null);
  const preferences = usePreferences();
  useEffect(() => {
    document.documentElement.lang = preferences.language;
  }, [preferences.language]);
  useEffect(() => {
    document.documentElement.dataset.uiStyle = resolveInterfaceStyle(
      preferences.interfaceStyle,
    );
  }, [preferences.interfaceStyle]);
  const [settings, setSettings] = useState(false);
  const store = useAppStore();
  const dock = useDockStore();
  const scope = store.activeId ?? GLOBAL;
  const project = store.workspaces.find((p) => p.id === scope);
  const tree = dock.layouts[scope];
  const [page, setPage] = useState<RootPage>(currentPage);
  const sidebar = preferences.workbenchSidebar;
  const [inventory, setInventory] = useState<HostInventory>();
  const [environments, setEnvironments] = useState<EnvironmentInventory>();
  const [hostError, setHostError] = useState('');
  const [projectDialog, setProjectDialog] = useState<ProjectDialogData | null>(
    null,
  );
  useEffect(() => {
    const ids = new Set(
      Object.entries(useDockStore.getState().layouts)
        .filter(
          ([key]) =>
            key.startsWith('vault-tab:') || key === '__vault_terminals',
        )
        .flatMap(([, tree]) => panels(tree))
        .map((p) => p.replace(/^terminal:/, '')),
    );
    useAppStore.setState((s) => ({
      layouts: Object.fromEntries(
        Object.entries(s.layouts).map(([owner, l]) => [
          owner,
          {
            ...l,
            tabs: l.tabs.map((t) =>
              ids.has(t.id) ? { ...t, surface: 'vault' as const } : t,
            ),
          },
        ]),
      ),
    }));
    useDockStore.setState((s) => ({
      layouts: Object.fromEntries(
        Object.entries(s.layouts)
          .map(([key, tree]) => {
            if (key.startsWith('vault-tab:') || key === '__vault_terminals')
              return [key, tree];
            let next: typeof tree | null = tree;
            for (const id of ids)
              if (next) next = removePanel(next, 'terminal:' + id);
            return [key, next];
          })
          .filter((entry) => entry[1]),
      ),
    }));
    if (!desktop) return;
    const drag = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (
        e.button !== 0 ||
        !target.closest('.application-bar') ||
        target.closest(
          'button,input,select,textarea,[role="tab"],.vault-global-tab',
        )
      )
        return;
      e.preventDefault();
      void getCurrentWindow()
        .startDragging()
        .catch(() => {});
    };
    document.addEventListener('mousedown', drag);
    return () => document.removeEventListener('mousedown', drag);
  }, []);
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
    const synced = () => { void refresh(); };
    window.addEventListener('rovide:vault-synced', synced);
    return () => window.removeEventListener('rovide:vault-synced', synced);
  }, [refresh]);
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
  useEffect(() => {
    const select = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      const found = Object.entries(useAppStore.getState().layouts).find(
        ([owner, l]) =>
          l.tabs.some(
            (t) => t.id === id && terminalSurface(owner, t) === 'workbench',
          ),
      );
      if (!found) return;
      const owner = found[0];
      if (owner !== GLOBAL) selectProject(owner);
      store.activateTab(owner, id);
      dock.open(owner, 'terminal:' + id, 'bottom');
      navigate('workbench');
    };
    window.addEventListener('rovide:workbench-terminal-select', select);
    return () =>
      window.removeEventListener('rovide:workbench-terminal-select', select);
  });
  const addProject = (kind: 'ssh' | 'local' | 'wsl', distribution?: string) =>
    setProjectDialog({ kind, distribution });
  const launchVault = (
    request: TerminalRequest,
    title: string,
    host?: Host,
  ) => {
    const id = store.openTab(VAULT_TERMINALS, 'terminal', {
      surface: 'vault',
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
      .filter(
        (t) =>
          t.kind === 'terminal' && terminalSurface(scope, t) === 'workbench',
      )
      .at(-1);
    if (last) dock.open(scope, `terminal:${last.id}`, 'bottom');
    else openTerminal();
  };
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      if (event.key === ',') {
        event.preventDefault();
        setSettings(true);
      }
      if (event.key === '`') {
        event.preventDefault();
        navigate('workbench');
        toggleTerminal();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  return (
    <div
      className={`rovide-app ${page}`}
      onContextMenu={(e) => {
        if (page === 'vault') e.preventDefault();
      }}
    >
      <header className="application-bar">
        <AppMenu
          onProject={() => addProject('local')}
          onTerminal={() => {
            if (desktop) {
              navigate('workbench');
              openTerminal();
            }
          }}
          onNavigate={navigate}
          onSettings={() => setSettings(true)}
          onReset={() => dock.reset(scope)}
          onToggleTerminal={toggleTerminal}
        />
        <div
          className="page-switcher"
          role="tablist"
          aria-label={t('固定页面')}
          data-page={page}
        >
          <span className="page-switch-indicator" />
          <button
            role="tab"
            aria-selected={page === 'workbench'}
            title="Workspace · Ctrl+1"
            onClick={() => navigate('workbench')}
          >
            <MessageSquare size={14} />
            <span>Workspace</span>
          </button>
          <button
            role="tab"
            aria-selected={page === 'vault'}
            title="SSH Vault · Ctrl+2"
            onClick={() => {
              navigate('vault');
              window.dispatchEvent(new Event('rovide:vault-home'));
            }}
          >
            <Server size={14} />
            <span>SSH Vault</span>
          </button>
          <span
            className="vault-menu-slot"
            ref={setVaultMenu}
            hidden={page !== 'vault'}
          />
        </div>
        <div className="vault-topbar-slot" ref={setVaultTopbar} />
        <div className="application-actions">
          <button
            className="settings-button"
            aria-label={t('打开设置')}
            onClick={() => setSettings(true)}
          >
            <Settings2 size={15} />
          </button>
        </div>
        <WindowControls />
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
          onTerminal={openTerminal}
          onLaunchTerminal={(request, title) => {
            const id = store.openTab(scope, 'terminal', {
              title,
              surface: 'workbench',
              environmentKind:
                request.type === 'ssh'
                  ? 'ssh'
                  : request.type === 'wsl'
                    ? 'wsl'
                    : 'local',
              hostId: request.type === 'ssh' ? request.hostId : undefined,
              distribution:
                request.type === 'wsl' ? request.distribution : undefined,
            });
            queueTerminal(id, request);
            dock.open(scope, 'terminal:' + id, 'bottom');
          }}
        />
        <Vault
          onReveal={() => navigate('vault')}
          topbar={vaultTopbar}
          menuAnchor={vaultMenu}
          visible={page === 'vault'}
          inventory={inventory}
          error={hostError}
          refresh={refresh}
          onLaunch={launchVault}
        />
      </div>
      <StatusBar
        page={page}
        inventory={inventory}
        onTerminalSpan={(wide) => {
          preferences.set({ terminalWide: wide });
          dock.terminalSpan(scope, wide);
        }}
      />
      <SettingsDialog
        open={settings}
        onClose={() => setSettings(false)}
        inventory={inventory}
        onTerminalSpan={(wide) => {
          preferences.set({ terminalWide: wide });
          dock.terminalSpan(scope, wide);
        }}
      />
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
