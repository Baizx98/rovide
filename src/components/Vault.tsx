import { useDiscardGuard } from './PropertyPanel';
import { VaultCard } from './VaultCard';
import { terminalSurface } from '../lib/terminal-surface';
import { createPortal } from 'react-dom';
import { AnchoredPopover } from './ui/AnchoredPopover';
import { useEffect, useState, useRef } from 'react';
import { HostIcon, HostSummary } from './HostIdentity';
import { flushSync } from 'react-dom';
import {
  FolderOpen,
  ChevronDown,
  Braces,
  FileClock,
  KeyRound,
  Server,
  SquareTerminal,
  PanelRight,
  Search,
  Plus,
  X,
} from 'lucide-react';
import {
  useVaultTabs,
  panels,
  dragNeighbor,
  boardName,
} from '../lib/vault-tabs';
import { dockEdge, useDockDrag } from '../lib/dock-drag';
import { useOperations } from '../lib/operations';
import { HostManager, TerminalHostEditor } from './HostManager';
import { TerminalView } from './TerminalView';
import { Modal } from './Modal';
import { Button } from './ui/button';
import { DockLayout, PANEL_DRAG, type PanelDescriptor } from './DockLayout';
import { ResizeHandle } from './ResizeHandle';
import { SftpExplorer } from './SftpExplorer';
import { Snippets, VaultLogs } from './VaultTools';
import { TerminalTools } from './TerminalTools';
import { useAppStore, type WorkTab } from '../lib/store';
import { useDockStore } from '../lib/dock-store';
import {
  groups,
  panelGroup,
  removePanel,
  movePanel,
  type Edge,
} from '../lib/dock';
import { usePreferences, useVaultData } from '../lib/ui-store';
import {
  disposeTerminal,
  queueTerminal,
  useTerminalStatus,
} from '../lib/terminal-runtime';
import { rankedHosts } from '../lib/terminal-context';
import {
  desktop,
  type Host,
  type HostInventory,
  type TerminalRequest,
} from '../lib/backend';
const LEGACY_SCOPE = '__vault_terminals';
type Section = 'hosts' | 'terminal' | 'keys' | 'snippets' | 'logs';
export function Vault({
  onReveal,
  topbar,
  menuAnchor,
  visible,
  inventory,
  error,
  refresh,
  onLaunch,
}: {
  onReveal?: () => void;
  topbar?: HTMLElement | null;
  menuAnchor?: HTMLElement | null;
  visible: boolean;
  inventory?: HostInventory;
  error: string;
  refresh: () => Promise<void>;
  onLaunch: (request: TerminalRequest, title: string, host?: Host) => string;
}) {
  const revealTerminal = useRef(false);
  const visibleNow = useRef(visible);
  visibleNow.current = visible;
  const [section, setSection] = useState<Section>('hosts');
  useEffect(() => {
    const home = () => {
      setSection('hosts');
      useOperations.setState({ vaultActive: false });
    };
    window.addEventListener('rovide:vault-home', home);
    return () => window.removeEventListener('rovide:vault-home', home);
  }, []);
  const librarySection = useRef<Section>('hosts');
  if (section !== 'terminal') librarySection.current = section;
  const [active, setActive] = useState<string | null>(null);
  const [sftpHost, setSftpHost] = useState<string>();
  const [follow, setFollow] = useState(
    usePreferences.getState().sftpFollowFocus,
  );
  const [focusRevision, setFocusRevision] = useState(0);
  const [sftpOpen, setSftpOpen] = useState(false);
  const [tools, setTools] = useState(false);
  const [snippetDirty, setSnippetDirty] = useState(false);
  const snippetGuard = useDiscardGuard(snippetDirty);
  const [editingHost, setEditingHost] = useState<Host>();
  const [editingTerminal, setEditingTerminal] = useState<string>();
  const [menu, setMenu] = useState<{
    panel: string;
    x: number;
    y: number;
  } | null>(null);
  const [renaming, setRenaming] = useState<string>();
  const [terminalName, setTerminalName] = useState('');
  const [query, setQuery] = useState('');
  const tabs = useVaultTabs();
  const SCOPE = tabs.active ?? '__vault_empty';
  const store = useAppStore(),
    dock = useDockStore(),
    preferences = usePreferences();
  useEffect(
    () => setFollow(preferences.sftpFollowFocus),
    [preferences.sftpFollowFocus],
  );
  const statuses = useTerminalStatus((s) => s.sessions);
  const usage = useVaultData((s) => s.hostUsage);
  const all = Object.entries(store.layouts).flatMap(([owner, l]) =>
    l.tabs
      .filter(
        (t) => t.kind === 'terminal' && terminalSurface(owner, t) === 'vault',
      )
      .map((tab) => ({ owner, tab })),
  );
  useEffect(() => {
    tabs.initialize(useDockStore.getState().layouts[LEGACY_SCOPE]);
    tabs.prune();
  }, []);
  useEffect(() => {
    if (visible) {
      if (revealTerminal.current) {
        revealTerminal.current = false;
        return;
      }
      setSection('hosts');
      useOperations.setState({ vaultActive: false });
    }
  }, [visible]);
  const selected = all.find(({ tab }) => tab.id === active);
  const tree = dock.layouts[SCOPE];
  const workspace = section === 'terminal';
  useEffect(() => {
    tabs.prune(
      new Set(
        Object.values(store.layouts).flatMap((l) =>
          l.tabs.filter((t) => t.kind === 'terminal').map((t) => t.id),
        ),
      ),
    );
    if (!useVaultTabs.getState().active && workspace) {
      setSection('hosts');
      useOperations.setState({ vaultActive: false });
    }
  }, [store.layouts]);
  const setTree = (next: import('../lib/dock').DockNode) =>
    useDockStore.setState((s) => ({
      layouts: { ...s.layouts, [SCOPE]: next },
    }));
  const focus = (id: string) => {
    setFocusRevision((v) => v + 1);
    const item = Object.entries(useAppStore.getState().layouts)
      .flatMap(([owner, l]) => l.tabs.map((tab) => ({ owner, tab })))
      .find(
        ({ owner, tab }) =>
          tab.id === id && terminalSurface(owner, tab) === 'vault',
      );
    setActive(id.startsWith('picker:') ? null : id);
    if (follow) setSftpHost(item?.tab.hostId);
    useOperations.setState({
      vaultHostId: item?.tab.hostId,
      vaultTerminalId: item?.tab.id,
    });
  };
  const showWorkspace = () => {
    if (!visibleNow.current) {
      revealTerminal.current = true;
      onReveal?.();
    }
    setSection('terminal');
    useOperations.setState({ vaultActive: true });
  };
  const select = (id: string) => {
    if (
      !Object.entries(useAppStore.getState().layouts).some(([owner, l]) =>
        l.tabs.some(
          (t) => t.id === id && terminalSurface(owner, t) === 'vault',
        ),
      )
    )
      return;
    const panel = 'terminal:' + id;
    const scope = useVaultTabs
      .getState()
      .scopes.find((scope) =>
        panels(useDockStore.getState().layouts[scope]).includes(panel),
      );
    if (scope) {
      tabs.activate(scope);
      const found = panelGroup(useDockStore.getState().layouts[scope], panel);
      if (found) dock.activate(scope, found.id, panel);
    } else tabs.open(panel);
    focus(id);
    showWorkspace();
  };
  useEffect(() => {
    const handler = (event: Event) =>
      select((event as CustomEvent<string>).detail);
    window.addEventListener('rovide:terminal-select', handler);
    return () => window.removeEventListener('rovide:terminal-select', handler);
  });
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu(null);
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, []);
  const launch = (
    request: TerminalRequest,
    title: string,
    host?: Host,
    target?: string,
  ) => {
    const id = onLaunch(request, title, host);
    if (host) useVaultData.getState().visit(host.id);
    const current = useDockStore.getState().layouts[SCOPE];
    const destination =
      target && current ? panelGroup(current, target) : undefined;
    if (destination && current && target) {
      const next = movePanel(
        current,
        `terminal:${id}`,
        destination.id,
        'center',
      );
      setTree(removePanel(next, target) ?? next);
    } else select(id);
    focus(id);
    showWorkspace();
    if (request.type === 'ssh') {
      setSftpHost(request.hostId);
      setFollow(true);
    }
    return id;
  };
  useEffect(() => {
    topbar
      ?.querySelector<HTMLElement>('[role=tab][aria-selected=true]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [tabs.active, topbar]);
  const addPicker = () => {
    const id = `picker:${crypto.randomUUID()}`;
    tabs.open(id);
    showWorkspace();
    focus(id);
  };
  const remove = (owner: string, tab: WorkTab) => {
    disposeTerminal(tab.id);
    store.closeTab(owner, tab.id);
    useDockStore.setState((s) => {
      const layouts = { ...s.layouts };
      for (const scope of Object.keys(layouts)) {
        const next = removePanel(layouts[scope], 'terminal:' + tab.id);
        if (next) layouts[scope] = next;
        else delete layouts[scope];
      }
      return { layouts };
    });
    tabs.prune();
    const nextScope = useVaultTabs.getState().active;
    const next = panels(
      nextScope ? useDockStore.getState().layouts[nextScope] : undefined,
    )[0];
    if (next) focus(next.replace(/^terminal:/, ''));
    else {
      setSection('hosts');
      useOperations.setState({
        vaultActive: false,
        vaultHostId: undefined,
        vaultTerminalId: undefined,
      });
    }
  };
  const closePanel = (panel: string) => {
    if (panel.startsWith('picker:')) {
      const scope = tabs.scopes.find((id) =>
        panels(useDockStore.getState().layouts[id]).includes(panel),
      );
      if (scope) {
        useDockStore.setState((s) => {
          const layouts = { ...s.layouts };
          const next = removePanel(layouts[scope], panel);
          if (next) layouts[scope] = next;
          else delete layouts[scope];
          return { layouts };
        });
        tabs.prune();
        if (scope === SCOPE) {
          const nextScope = useVaultTabs.getState().active;
          const next = panels(
            nextScope ? useDockStore.getState().layouts[nextScope] : undefined,
          )[0];
          if (next) focus(next.replace(/^terminal:/, ''));
          else {
            setSection('hosts');
            useOperations.setState({
              vaultActive: false,
              vaultHostId: undefined,
            });
          }
        }
      }
      return;
    }
    const found = all.find(({ tab }) => `terminal:${tab.id}` === panel);
    if (!found) return;
    remove(found.owner, found.tab);
  };
  const duplicate = (panel: string, edge?: Edge) => {
    const found = all.find(({ tab }) => `terminal:${tab.id}` === panel);
    const host = inventory?.hosts.find((h) => h.id === found?.tab.hostId);
    const current = useDockStore.getState().layouts[SCOPE],
      destination = current && panelGroup(current, panel);
    if (!host || !destination || !desktop) return;
    const directory = statuses[found!.tab.id]?.cwd ?? found!.tab.directory;
    const id = onLaunch(
      { type: 'ssh', hostId: host.id, directory },
      host.name,
      host,
    );
    useVaultData.getState().visit(host.id);
    if (edge)
      setTree(movePanel(current, `terminal:${id}`, destination.id, edge));
    else tabs.open(`terminal:${id}`);
    focus(id);
  };
  const describe = (panel: string): PanelDescriptor => {
    if (panel.startsWith('picker:'))
      return {
        title: '新建连接',
        icon: Server,
        content: () => (
          <div className="terminal-host-picker">
            <div className="picker-search">
              <Search size={16} />
              <input
                aria-label="搜索 SSH 连接"
                placeholder="搜索名称、地址或标签"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <div
              className={`host-grid ${preferences.hostView === 'list' ? 'host-list' : ''}`}
            >
              {rankedHosts(inventory?.hosts ?? [], usage)
                .filter((h) =>
                  `${h.name} ${h.target} ${(h.tags ?? []).join(' ')}`
                    .toLowerCase()
                    .includes(query.toLowerCase()),
                )
                .map((h) => (
                  <VaultCard
                    key={h.id}
                    title={h.name}
                    icon={<HostIcon host={h} size={26} />}
                    detail={<HostSummary host={h} />}
                    onOpen={() => {
                      if (desktop)
                        launch({ type: 'ssh', hostId: h.id }, h.name, h, panel);
                    }}
                    onSelect={() => {
                      if (desktop)
                        launch({ type: 'ssh', hostId: h.id }, h.name, h, panel);
                    }}
                    onEdit={() => {
                      setEditingTerminal(undefined);
                      setEditingHost(h);
                    }}
                    actions={[
                      {
                        label: 'Quick Connect',
                        action: () =>
                          launch(
                            { type: 'ssh', hostId: h.id },
                            h.name,
                            h,
                            panel,
                          ),
                      },
                      {
                        label: 'Edit host details',
                        action: () => {
                          setEditingTerminal(undefined);
                          setEditingHost(h);
                        },
                      },
                    ]}
                  />
                ))}
            </div>
            {!inventory?.hosts.length && (
              <p className="muted">请先在 Hosts 添加连接</p>
            )}
          </div>
        ),
      };
    const found = all.find(({ tab }) => `terminal:${tab.id}` === panel);
    return found
      ? {
          title: found.tab.title,
          icon: SquareTerminal,
          headerActions: (
            <HostSummary
              host={inventory?.hosts.find((h) => h.id === found.tab.hostId)}
            />
          ),
          content: (shown) => (
            <TerminalView
              embeddedHeader
              compactConnection={!!tree && panels(tree).length > 1}
              onEdit={() => {
                const h = inventory?.hosts.find(
                  (h) => h.id === found.tab.hostId,
                );
                if (h) {
                  setEditingTerminal(found.tab.id);
                  setEditingHost(h);
                }
              }}
              onClose={() => closePanel(panel)}
              tab={found.tab}
              host={inventory?.hosts.find((h) => h.id === found.tab.hostId)}
              visible={shown}
              onBind={(hostId) =>
                store.updateTab(found.owner, found.tab.id, { hostId })
              }
            />
          ),
        }
      : {
          title: '新建连接',
          icon: Server,
          content: () => (
            <button
              onClick={() => {
                setSection('hosts');
                useOperations.setState({ vaultActive: false });
              }}
            >
              打开 Hosts 选择连接
            </button>
          ),
        };
  };
  const activeStatus = active ? statuses[active] : undefined;
  const toolsAvailable =
    !editingHost &&
    !!activeStatus &&
    ['connected', 'running'].includes(activeStatus.status);
  const sftpHosts = (inventory?.hosts ?? []).filter(
    (h) => h.id === sftpHost || all.some(({ tab }) => tab.hostId === h.id),
  );
  const navigation = (
    <nav className="vault-dropdown-navigation" aria-label="Vault 导航">
      {[
        { id: 'hosts', label: 'Hosts', icon: Server },
        { id: 'keys', label: 'Keychain', icon: KeyRound },
        { id: 'snippets', label: 'Snippets', icon: Braces },
        { id: 'logs', label: 'Logs', icon: FileClock },
      ].map((item) => (
        <button
          key={item.id}
          data-dismiss-popover
          aria-label={item.label}
          title={item.label}
          className={section === item.id ? 'selected' : ''}
          onClick={() => {
            if (item.id === 'terminal') {
              showWorkspace();
              if (!active && tree)
                focus(groups(tree)[0].active.replace(/^terminal:/, ''));
            } else {
              if (!visibleNow.current) revealTerminal.current = true;
              onReveal?.();
              setSection(item.id as Section);
              useOperations.setState({ vaultActive: false });
            }
          }}
        >
          <item.icon size={14} />
          {item.label}
        </button>
      ))}
    </nav>
  );
  return (
    <div
      onContextMenu={(e) => e.preventDefault()}
      className={`vault-page ${preferences.vaultCollapsed ? 'vault-collapsed' : ''}`}
      style={{ display: visible ? 'flex' : 'none' }}
    >
      <main className="vault-main">
        {visible &&
          menuAnchor &&
          createPortal(
            <AnchoredPopover
              label="SSH Vault 页面"
              icon={<ChevronDown size={13} />}
            >
              {navigation}
            </AnchoredPopover>,
            menuAnchor,
          )}
        {topbar &&
          createPortal(
            <div
              className="vault-global-tabs"
              onDragOver={(e) => {
                if (e.dataTransfer.types.includes(PANEL_DRAG))
                  e.preventDefault();
              }}
              onDrop={(e) => {
                e.preventDefault();
                try {
                  const payload = JSON.parse(
                    e.dataTransfer.getData(PANEL_DRAG),
                  );
                  if (
                    payload.scope?.startsWith('vault-tab:') &&
                    panels(
                      useDockStore.getState().layouts[payload.scope],
                    ).includes(payload.panel)
                  ) {
                    tabs.restore(payload.scope, payload.panel);
                    focus(payload.panel.replace(/^terminal:/, ''));
                    showWorkspace();
                  }
                } catch {}
              }}
              role="tablist"
              aria-label="SSH 终端标签"
            >
              <div
                className="vault-tab-scroll"
                onWheel={(e) => {
                  if (e.deltaY || e.deltaX) {
                    e.currentTarget.scrollLeft += e.deltaX || e.deltaY;
                    e.preventDefault();
                  }
                }}
              >
                {tabs.scopes.map((scope) => {
                  const ps = panels(dock.layouts[scope]);
                  const title = ps[0]?.startsWith('picker:')
                    ? 'New'
                    : ps.length > 1
                      ? boardName(
                          tabs.scopes
                            .filter((id) => panels(dock.layouts[id]).length > 1)
                            .indexOf(scope),
                        )
                      : describe(ps[0] ?? '').title;
                  const tabHost = inventory?.hosts.find(
                    (h) =>
                      h.id ===
                      all.find(({ tab }) => 'terminal:' + tab.id === ps[0])?.tab
                        .hostId,
                  );
                  const backgroundActive = ps.some((p) => {
                    const status = statuses[p.replace(/^terminal:/, '')];
                    return (
                      status?.alternateScreen &&
                      ['connected', 'running'].includes(status.status)
                    );
                  });
                  return (
                    <div
                      data-connection={
                        statuses[ps[0]?.replace(/^terminal:/, '')]?.status
                      }
                      className={`vault-global-tab ${visible && workspace && SCOPE === scope ? 'active' : ''}`}
                      key={scope}
                      role="tab"
                      tabIndex={0}
                      aria-selected={workspace && SCOPE === scope}
                      onKeyDown={(e) => {
                        if (
                          e.target === e.currentTarget &&
                          (e.key === 'Enter' || e.key === ' ')
                        ) {
                          e.preventDefault();
                          tabs.activate(scope);
                          showWorkspace();
                          focus(ps[0]?.replace(/^terminal:/, '') ?? '');
                        }
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        tabs.activate(scope);
                        setMenu({ panel: ps[0], x: e.clientX, y: e.clientY });
                      }}
                      onPointerDown={(e) => {
                        if (
                          e.button !== 0 ||
                          (e.target as HTMLElement).closest('.global-tab-close')
                        )
                          return;
                        const x = e.clientX,
                          y = e.clientY;
                        let moved = false;
                        e.currentTarget.setPointerCapture(e.pointerId);
                        const move = (ev: PointerEvent) => {
                          if (tabs.scopes.length < 2) return;
                          if (
                            Math.hypot(ev.clientX - x, ev.clientY - y) < 8 &&
                            !moved
                          )
                            return;
                          if (!moved && ps.length === 1) {
                            const neighbor = dragNeighbor(
                              tabs.scopes,
                              scope,
                              useDockStore.getState().layouts,
                            );
                            if (neighbor)
                              flushSync(() => {
                                tabs.activate(neighbor);
                                showWorkspace();
                                focus(
                                  panels(
                                    useDockStore.getState().layouts[neighbor],
                                  )[0].replace(/^terminal:/, ''),
                                );
                              });
                          }
                          if (
                            !dragNeighbor(
                              tabs.scopes,
                              scope,
                              useDockStore.getState().layouts,
                            ) &&
                            ps.length === 1
                          )
                            return;
                          moved = true;
                          const el = document
                            .elementFromPoint(ev.clientX, ev.clientY)
                            ?.closest<HTMLElement>('[data-dock-group]');
                          useDockDrag.setState({
                            drag: el
                              ? {
                                  scope: el.dataset.dockScope!,
                                  target: el.dataset.dockGroup!,
                                  panel: ps[0],
                                  edge: dockEdge(
                                    el.getBoundingClientRect(),
                                    ev.clientX,
                                    ev.clientY,
                                  ),
                                }
                              : undefined,
                          });
                        };
                        const up = () => {
                          window.removeEventListener('pointermove', move);
                          window.removeEventListener('pointerup', up);
                          window.removeEventListener('pointercancel', cancel);
                          window.removeEventListener('blur', cancel);
                          const dest = useDockDrag.getState().drag;
                          if (moved && dest && ps.length === 1) {
                            tabs.merge(
                              scope,
                              ps[0],
                              dest.scope,
                              dest.target,
                              dest.edge,
                            );
                            focus(ps[0].replace(/^terminal:/, ''));
                          } else {
                            tabs.activate(scope);
                            showWorkspace();
                            focus(ps[0]?.replace(/^terminal:/, '') ?? '');
                          }
                          useDockDrag.setState({ drag: undefined });
                        };
                        const cancel = () => {
                          window.removeEventListener('pointermove', move);
                          window.removeEventListener('pointerup', up);
                          window.removeEventListener('pointercancel', cancel);
                          window.removeEventListener('blur', cancel);
                          useDockDrag.setState({ drag: undefined });
                        };
                        window.addEventListener('pointermove', move);
                        window.addEventListener('pointerup', up, {
                          once: true,
                        });
                        window.addEventListener('pointercancel', cancel, {
                          once: true,
                        });
                        window.addEventListener('blur', cancel, { once: true });
                      }}
                    >
                      <span className="terminal-tab-icon">
                        <HostIcon
                          host={tabHost}
                          local={!tabHost && !ps[0]?.startsWith('picker:')}
                          size={15}
                        />
                        {backgroundActive &&
                          !(workspace && SCOPE === scope) && (
                            <i className="terminal-activity-dot" />
                          )}
                      </span>
                      <span>{title}</span>
                      <button
                        className="global-tab-close"
                        aria-label={`关闭 ${title}`}
                        onClick={() => ps.forEach(closePanel)}
                      >
                        <X size={12} />
                      </button>
                    </div>
                  );
                })}
              </div>
              <button
                className="vault-global-add"
                aria-label="新建 New 标签"
                onClick={addPicker}
              >
                <Plus size={16} />
              </button>
              {visible && workspace && toolsAvailable && (
                <button
                  className="vault-sidebar-toggle"
                  aria-label="切换侧边栏"
                  title="Sidebar"
                  aria-pressed={sftpOpen || tools}
                  onClick={() => {
                    if (sftpOpen || tools) {
                      snippetGuard.request(() => {
                        setSftpOpen(false);
                        setTools(false);
                      });
                    } else setSftpOpen(true);
                  }}
                >
                  <PanelRight size={16} />
                </button>
              )}
            </div>,
            topbar,
          )}
        <div className="vault-library-content" hidden={workspace}>
          <HostManager
            section={librarySection.current === 'keys' ? 'keys' : 'hosts'}
            visible={
              librarySection.current === 'hosts' ||
              librarySection.current === 'keys'
            }
            onReturn={(target) => {
              setSection(target ?? librarySection.current);
              useOperations.setState({ vaultActive: false });
            }}
            inventory={inventory}
            error={error}
            groupFilter=""
            refresh={refresh}
            onLaunch={launch}
          />
          {librarySection.current === 'snippets' ? (
            <Snippets onSelect={select} />
          ) : librarySection.current === 'logs' ? (
            <VaultLogs inventory={inventory} />
          ) : null}
        </div>
        <div className="vault-session-workspace" hidden={!workspace}>
          <div className="vault-session-body">
            <div className="vault-terminal-dock">
              {tree && (
                <DockLayout
                  scope={SCOPE}
                  focusedPanel={active ? `terminal:${active}` : undefined}
                  paneMode
                  splitPane={!!tree && groups(tree).length > 1}
                  onRestore={(panel) => {
                    tabs.restore(SCOPE, panel);
                    focus(panel.replace(/^terminal:/, ''));
                  }}
                  tree={tree}
                  describe={describe}
                  visible={visible && workspace}
                  onPanelFocus={(panel) =>
                    focus(panel.replace(/^terminal:/, ''))
                  }

                  onTabMenu={(panel, x, y) => {
                    setMenu({
                      panel,
                      x: Math.max(0, Math.min(x, window.innerWidth - 240)),
                      y: Math.max(0, Math.min(y, window.innerHeight - 260)),
                    });
                  }}
                  onClose={closePanel}
                />
              )}
            </div>
            {toolsAvailable && (sftpOpen || tools) && (
              <ResizeHandle
                measureSibling
                value={preferences.sftpWidth}
                onChange={(sftpWidth) => preferences.set({ sftpWidth })}
                label="调整 SFTP 宽度"
                min={220}
                max={650}
                reverse
              />
            )}
            <div
              className="vault-sftp-wrap"
              style={{
                width: `min(${preferences.sftpWidth}px, 38%)`,
                display:
                  toolsAvailable && (sftpOpen || tools) ? 'flex' : 'none',
              }}
            >
              <nav className="vault-sidebar-nav">
                <button
                  aria-pressed={sftpOpen}
                  onClick={() => {
                    snippetGuard.request(() => {
                      setSftpOpen(true);
                      setTools(false);
                    });
                  }}
                >
                  <FolderOpen size={15} />
                  SFTP
                </button>
                <button
                  aria-pressed={tools}
                  onClick={() => {
                    setTools(true);
                    setSftpOpen(false);
                  }}
                >
                  <Braces size={15} />
                  Snippets
                </button>
                <button
                  className="sidebar-close"
                  aria-label="Close sidebar"
                  onClick={() => {
                    snippetGuard.request(() => {
                      setSftpOpen(false);
                      setTools(false);
                    });
                  }}
                >
                  <X size={15} />
                </button>
              </nav>
              <div className="vault-sidebar-body" hidden={!sftpOpen}>
                <SftpExplorer
                  onClose={() => setSftpOpen(false)}
                  hosts={sftpHosts}
                  hostId={sftpHost}
                  visible={visible && workspace && toolsAvailable && sftpOpen}
                  follow={follow}
                  focusRevision={focusRevision}
                  cwd={follow ? activeStatus?.cwd : undefined}
                  terminalId={follow ? (active ?? undefined) : undefined}
                  onFollow={() => {
                    setFollow(!follow);
                    if (!follow) setSftpHost(selected?.tab.hostId);
                  }}
                  onHost={(id) => {
                    setSftpHost(id);
                    setFollow(false);
                  }}
                />
              </div>
              {tools && (
                <div className="vault-sidebar-body">
                  <TerminalTools
                    terminalId={active ?? undefined}
                    onDirty={setSnippetDirty}
                  />
                </div>
              )}
            </div>
            {editingHost && (
              <TerminalHostEditor
                host={editingHost}
                inventory={inventory}
                onClose={() => setEditingHost(undefined)}
                onLaunch={launch}
                onSaved={async (h, connect) => {
                  await refresh();
                  setEditingHost(undefined);
                  if (connect && editingTerminal)
                    queueTerminal(editingTerminal, {
                      type: 'ssh',
                      hostId: h.id,
                    });
                  else if (connect)
                    launch({ type: 'ssh', hostId: h.id }, h.name, h);
                }}
              />
            )}
          </div>
        </div>
      </main>
      {snippetGuard.confirmation}
      {menu && (
        <>
          <button
            className="menu-dismiss"
            aria-label="关闭终端菜单"
            onClick={() => setMenu(null)}
          />
          <div
            className="terminal-context-menu"
            role="menu"
            style={{ left: menu.x, top: menu.y }}
          >
            {[
              { label: '重复终端', run: () => duplicate(menu.panel) },
              {
                label: '水平拆分终端（上下）',
                run: () => duplicate(menu.panel, 'bottom'),
              },
              {
                label: '垂直拆分终端（左右）',
                run: () => duplicate(menu.panel, 'right'),
              },
              {
                label: '重命名',
                run: () => {
                  const item = all.find(
                    ({ tab }) => `terminal:${tab.id}` === menu.panel,
                  );
                  if (item) {
                    setRenaming(item.tab.id);
                    setTerminalName(item.tab.title);
                  }
                },
              },
              { label: '关闭标签页', run: () => closePanel(menu.panel) },
            ].map((item) => (
              <button
                key={item.label}
                role="menuitem"
                disabled={
                  !menu.panel.startsWith('terminal:') &&
                  item.label !== '关闭标签页'
                }
                onClick={() => {
                  item.run();
                  setMenu(null);
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
        </>
      )}
      <Modal
        title="重命名终端"
        description=""
        open={!!renaming}
        onClose={() => setRenaming(undefined)}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const item = all.find(({ tab }) => tab.id === renaming);
            if (item)
              store.updateTab(item.owner, item.tab.id, {
                title: terminalName.trim(),
              });
            setRenaming(undefined);
          }}
        >
          <label className="form-field">
            终端名称
            <input
              required
              maxLength={120}
              value={terminalName}
              onChange={(e) => setTerminalName(e.target.value)}
            />
          </label>
          <div className="dialog-actions">
            <Button type="submit">保存</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
