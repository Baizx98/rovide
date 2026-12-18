import { suggestions, useRecall } from '../lib/command-recall';
import { t, ui } from '../lib/i18n';
import { workspaceKey } from '../lib/quick-connect';
import { RemoteEditorBoundary } from './RemoteEditorBoundary';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { lazy, Suspense } from 'react';
import {
  useRemoteEditors,
  useRemoteDocuments,
  documentId,
  type RemoteRef,
} from '../lib/remote-documents';
import { parentPath } from '../lib/sftp-files';
import { useDiscardGuard } from './PropertyPanel';
import { TerminalLauncher, type HostAction } from './TerminalLauncher';
import { createPortal } from 'react-dom';
import { useEffect, useState, useRef } from 'react';
import { HostIcon, HostSummary } from './HostIdentity';
import { focusTab, navigateMenu } from './ui/keyboard-navigation';
import { flushStorage } from '../lib/app-storage';
import {
  FolderOpen,
  FileCode2,
  Cloud,
  LayoutDashboard,
  Search,
  Braces,
  FileClock,
  KeyRound,
  Server,
  SquareTerminal,
  PanelsTopLeft,
  Columns2,
  Rows2,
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
  focusTerminal,
  pasteSnippet,
  isLive,
  queueTerminal,
  useTerminalStatus,
} from '../lib/terminal-runtime';
import { rankedHosts } from '../lib/terminal-context';
import {
  backend,
  desktop,
  type Host,
  type HostInventory,
  type TerminalRequest,
} from '../lib/backend';
const RemoteEditorPane = lazy(() => import('./RemoteEditorPane'));
const LEGACY_SCOPE = '__vault_terminals';
type Section = 'start' | 'hosts' | 'terminal' | 'keys' | 'snippets' | 'logs';
export function Vault({
  topbar,
  onSync,
  inventory,
  error,
  refresh,
  onLaunch,
}: {
  topbar?: HTMLElement | null;
  onSync: () => void;
  inventory?: HostInventory;
  error: string;
  refresh: () => Promise<void>;
  onLaunch: (request: TerminalRequest, title: string, host?: Host) => string;
}) {
  const editors = useRemoteEditors(),
    remoteDocuments = useRemoteDocuments();
  const [closingEditor, setClosingEditor] = useState<string>(),
    [editorError, setEditorError] = useState(''),
    [closingApp, setClosingApp] = useState(false),
    [editorBusy, setEditorBusy] = useState(false);
  const [closeEditorError, setCloseEditorError] = useState('');
  const lastTerminalScope = useRef<string | undefined>(undefined);
  const tabScroll = useRef<HTMLDivElement>(null);
  const [section, setSection] = useState<Section>('start');
  const [palette, setPalette] = useState(false);
  const [focusKey, refocus] = useState(0);
  const hostAction = useRef<((action: HostAction) => void) | null>(null);
  const [groupFilter, setGroupFilter] = useState('');
  const [closingPanels, setClosingPanels] = useState<string[]>([]);
  const [confirmExit, setConfirmExit] = useState(false);
  useEffect(() => {
    const home = () => {
      setSection('start');
      useOperations.setState({ vaultActive: false });
    };
    window.addEventListener('rovide:vault-home', home);
    return () => window.removeEventListener('rovide:vault-home', home);
  }, []);
  const librarySection = useRef<Section>('hosts');
  if (section !== 'terminal' && section !== 'start')
    librarySection.current = section;
  const [active, setActive] = useState<string | null>(null);
  const [sftpHost, setSftpHost] = useState<string>();
  const [editorSftpOverride, setEditorSftpOverride] = useState<{
    fileId: string;
    hostId: string;
  }>();
  const [sftpReveal, setSftpReveal] = useState<
    RemoteRef & { revision: number }
  >();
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
  const terminalMenuRef = useRef<HTMLDivElement>(null);
  const terminalMenuOrigin = useRef<HTMLElement | null>(null);
  const dismissTerminalMenu = () => {
    setMenu(null);
    terminalMenuOrigin.current?.focus({ preventScroll: true });
  };
  const openTerminalMenu = (
    panel: string,
    x: number,
    y: number,
    origin?: HTMLElement,
  ) => {
    terminalMenuOrigin.current =
      origin ?? (document.activeElement as HTMLElement | null);
    setMenu({
      panel,
      x: Math.max(4, Math.min(x, window.innerWidth - 240)),
      y: Math.max(4, Math.min(y, window.innerHeight - 260)),
    });
  };
  const [renaming, setRenaming] = useState<string>();
  const [terminalName, setTerminalName] = useState('');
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
  const liveCount = Object.values(statuses).filter(isLive).length;
  const usage = useVaultData((s) => s.hostUsage);
  const all = Object.entries(store.layouts).flatMap(([owner, l]) =>
    l.tabs
      .filter((tab) => tab.kind === 'terminal')
      .map((tab) => ({ owner, tab })),
  );
  useEffect(() => {
    tabs.initialize(useDockStore.getState().layouts[LEGACY_SCOPE]);
    tabs.prune();
  }, []);
  const selected = all.find(({ tab }) => tab.id === active);
  const tree = dock.layouts[SCOPE];
  const workspace = section === 'terminal';
  useEffect(() => {
    const strip = tabScroll.current;
    if (!strip) return;
    const scroll = (e: WheelEvent) => {
      if (e.ctrlKey || strip.scrollWidth <= strip.clientWidth) return;
      const delta = e.deltaX || e.deltaY;
      if (!delta) return;
      const unit =
        e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? strip.clientWidth : 1;
      e.preventDefault();
      strip.scrollLeft += delta * unit;
    };
    strip.addEventListener('wheel', scroll, { passive: false });
    return () => strip.removeEventListener('wheel', scroll);
  }, [topbar]);
  useEffect(() => {
    const strip = tabScroll.current;
    if (!strip || !workspace) return;
    const reveal = () => {
      const activeTab = strip.querySelector('[aria-selected="true"]');
      if (!activeTab) return;
      const viewport = strip.getBoundingClientRect();
      const item = activeTab.getBoundingClientRect();
      if (item.left < viewport.left)
        strip.scrollLeft += item.left - viewport.left;
      else if (item.right > viewport.right)
        strip.scrollLeft += item.right - viewport.right;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(strip);
    return () => observer.disconnect();
  }, [topbar, workspace, SCOPE]);
  const editorId = panels(tree)
    .find((p) => p.startsWith('editor:'))
    ?.slice(7);
  const editorGroup = editorId ? editors.groups[editorId] : undefined;
  const editorFile = editorGroup?.files.find(
    (file) => documentId(file) === editorGroup.active,
  );
  const editorOverride =
    editorFile && editorSftpOverride?.fileId === documentId(editorFile)
      ? editorSftpOverride
      : undefined;
  const effectiveSftpHost =
    editorOverride?.hostId ?? editorFile?.hostId ?? sftpHost;
  const rightEditor = editors.right[SCOPE];
  if (
    workspace &&
    !editorId &&
    panels(tree).some((p) => p.startsWith('terminal:'))
  )
    lastTerminalScope.current = SCOPE;
  useEffect(() => {
    if (!desktop) return;
    const requestClose = (e: Event) => {
      if (Object.values(useTerminalStatus.getState().sessions).some(isLive)) {
        e.preventDefault();
        setConfirmExit(true);
        return;
      }
      if (
        Object.values(useRemoteDocuments.getState().files).some(
          (d) => d.dirty || d.status === 'saving',
        )
      ) {
        e.preventDefault();
        setCloseEditorError('');
        setClosingApp(true);
      }
    };
    window.addEventListener('rovide:before-close', requestClose);
    return () =>
      window.removeEventListener('rovide:before-close', requestClose);
  }, []);
  const finishCloseApp = async () => {
    try {
      await flushStorage();
      await getCurrentWindow().destroy();
    } catch {
      if (closingApp) setCloseEditorError(t('配置保存失败，点击重试'));
      else setEditorError(t('配置保存失败，点击重试'));
    }
  };
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (
        Object.values(useRemoteDocuments.getState().files).some((d) => d.dirty)
      ) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, []);
  useEffect(() => {
    tabs.prune(
      new Set(
        Object.values(store.layouts).flatMap((l) =>
          l.tabs.filter((t) => t.kind === 'terminal').map((t) => t.id),
        ),
      ),
    );
  }, [store.layouts]);
  useEffect(() => {
    if (workspace && !tree) {
      setSection('start');
      useOperations.setState({
        vaultActive: false,
        vaultHostId: undefined,
        vaultTerminalId: undefined,
      });
    }
  }, [workspace, tree]);
  const setTree = (next: import('../lib/dock').DockNode) =>
    useDockStore.setState((s) => ({
      layouts: { ...s.layouts, [SCOPE]: next },
    }));
  const focus = (id: string) => {
    if (id === active) return;
    setFocusRevision((v) => v + 1);
    const item = Object.entries(useAppStore.getState().layouts)
      .flatMap(([owner, l]) => l.tabs.map((tab) => ({ owner, tab })))
      .find(({ tab }) => tab.id === id && tab.kind === 'terminal');
    setActive(item?.tab.id ?? null);
    if (follow) setSftpHost(item?.tab.hostId);
    useOperations.setState({
      vaultHostId: item?.tab.hostId,
      vaultTerminalId: item?.tab.id,
    });
  };
  const showWorkspace = () => {
    setSection('terminal');
    useOperations.setState({ vaultActive: true });
  };
  const activateScope = (scope: string) => {
    const available = panels(dock.layouts[scope]);
    const id =
      active && available.includes('terminal:' + active)
        ? active
        : (available[0]?.replace(/^terminal:/, '') ?? '');
    tabs.activate(scope);
    showWorkspace();
    focus(id);
    if (active === id) focusTerminal(id);
  };
  const select = (id: string) => {
    if (
      !Object.values(useAppStore.getState().layouts).some((layout) =>
        layout.tabs.some((tab) => tab.id === id && tab.kind === 'terminal'),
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
    if (menu)
      terminalMenuRef.current
        ?.querySelector<HTMLButtonElement>('button:not(:disabled)')
        ?.focus();
  }, [menu]);
  const launch = (
    request: TerminalRequest,
    title: string,
    host?: Host,
    target?: string,
  ) => {
    if (request.type === 'ssh' && request.persistentSession && !target) {
      const existing = all.find(
        ({ tab }) =>
          tab.hostId === request.hostId &&
          tab.persistentSession === request.persistentSession &&
          isLive(statuses[tab.id]),
      );
      if (existing) {
        select(existing.tab.id);
        return existing.tab.id;
      }
    }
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
      if (host?.workspace?.sftp === 'auto')
        preferences.set({ vaultCollapsed: false });
      setSftpHost(request.hostId);
      setFollow(true);
    }
    return id;
  };
  const addPicker = () => {
    refocus((k) => k + 1);
    setSection('start');
    useOperations.setState({ vaultActive: false });
  };
  useEffect(() => {
    window.addEventListener('rovide:new-terminal', addPicker);
    return () => window.removeEventListener('rovide:new-terminal', addPicker);
  });
  const remove = (owner: string, tab: WorkTab, background: boolean) => {
    if (!background) {
      disposeTerminal(tab.id);
      store.closeTab(owner, tab.id);
    }
    useDockStore.setState((s) => {
      const layouts = { ...s.layouts };
      for (const scope of tabs.scopes) {
        if (
          !layouts[scope] ||
          !panelGroup(layouts[scope], 'terminal:' + tab.id)
        )
          continue;
        const next = removePanel(layouts[scope], 'terminal:' + tab.id);
        if (next) layouts[scope] = next;
        else delete layouts[scope];
      }
      return { layouts };
    });
    tabs.prune();
    for (const [scope, id] of Object.entries(
      useRemoteEditors.getState().right,
    )) {
      if (!useDockStore.getState().layouts[scope]) {
        editors.detach(id);
        if (editors.groups[id]?.files.length) tabs.open('editor:' + id);
        else editors.closeGroup(id);
      }
    }
    const nextScope = useVaultTabs.getState().active;
    const remaining = panels(
      nextScope ? useDockStore.getState().layouts[nextScope] : undefined,
    );
    if (remaining.length) {
      if (!remaining.includes('terminal:' + active))
        focus(remaining[0].replace(/^terminal:/, ''));
    } else {
      setActive(null);
      setSection('start');
      useOperations.setState({
        vaultActive: false,
        vaultHostId: undefined,
        vaultTerminalId: undefined,
      });
    }
  };
  const finishPanel = (panel: string, background = false) => {
    if (panel.startsWith('editor:')) {
      requestCloseEditor(panel.slice(7));
      return;
    }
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
            setSection('start');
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
    remove(found.owner, found.tab, background);
  };
  const requestClose = (items: string[]) => {
    if (
      items.some(
        (p) => p.startsWith('terminal:') && isLive(statuses[p.slice(9)]),
      )
    )
      setClosingPanels(items);
    else items.forEach((p) => finishPanel(p));
  };
  const closePanel = (panel: string) => requestClose([panel]);
  const finishClosing = (background: boolean) => {
    closingPanels.forEach((panel) => finishPanel(panel, background));
    setClosingPanels([]);
    requestAnimationFrame(() => {
      const id = useOperations.getState().vaultTerminalId;
      if (id) focusTerminal(id);
    });
  };
  const duplicate = (panel: string, edge?: Edge) => {
    const found = all.find(({ tab }) => `terminal:${tab.id}` === panel);
    const host = inventory?.hosts.find((h) => h.id === found?.tab.hostId);
    const current = useDockStore.getState().layouts[SCOPE],
      destination = current && panelGroup(current, panel);
    if (!found || !destination || !desktop) return;
    const tab = found.tab;
    const directory = statuses[tab.id]?.cwd ?? tab.directory;
    if (tab.hostId && !host) return;
    const request: TerminalRequest = host
      ? { type: 'ssh', hostId: host.id, directory }
      : tab.environmentKind === 'wsl' && tab.distribution
        ? { type: 'wsl', distribution: tab.distribution, directory }
        : { type: 'local', directory };
    const id = onLaunch(
      request,
      request.type === 'local' ? 'PowerShell' : tab.title,
      host,
    );
    if (host) useVaultData.getState().visit(host.id);
    if (edge)
      setTree(movePanel(current, `terminal:${id}`, destination.id, edge));
    else tabs.open(`terminal:${id}`);
    focus(id);
    showWorkspace();
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        e.isComposing ||
        e.repeat ||
        e.altKey ||
        e.metaKey ||
        menu ||
        document.querySelector(
          '[role="dialog"],[role="menu"],.traditional-menu',
        )
      )
        return;
      const code = workspaceKey(e);
      if (
        e.ctrlKey &&
        ((!workspace && !e.shiftKey && code === 'KeyK') ||
          (e.shiftKey && code === 'KeyP'))
      ) {
        e.preventDefault();
        e.stopPropagation();
        if (section === 'start') refocus((k) => k + 1);
        else setPalette(true);
        return;
      }
      if (
        section === 'start' &&
        tree &&
        e.key === 'Escape' &&
        !e.ctrlKey &&
        !(e.target instanceof HTMLInputElement && e.target.value)
      ) {
        showWorkspace();
        return;
      }
      if (
        e.ctrlKey &&
        !e.shiftKey &&
        workspace &&
        tabs.scopes.length > 1 &&
        (code === 'PageUp' || code === 'PageDown')
      ) {
        const index = tabs.scopes.indexOf(SCOPE);
        const offset = code === 'PageDown' ? 1 : -1;
        activateScope(
          tabs.scopes[
            (index + offset + tabs.scopes.length) % tabs.scopes.length
          ],
        );
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (!e.ctrlKey || !e.shiftKey) return;
      if (
        code !== 'KeyT' &&
        (e.target as HTMLElement).closest?.(
          'input, textarea:not(.xterm-helper-textarea), [contenteditable="true"]',
        )
      )
        return;
      if (code === 'KeyT') addPicker();
      else if (
        workspace &&
        active &&
        !editorId &&
        (code === 'KeyD' || code === 'KeyE')
      )
        duplicate('terminal:' + active, code === 'KeyD' ? 'right' : 'bottom');
      else if (workspace && active && code === 'KeyW')
        closePanel('terminal:' + active);
      else if (workspace && tree && code === 'KeyN') {
        const ids = groups(tree)
          .map((g) => g.active)
          .filter((p) => p.startsWith('terminal:'));
        if (ids.length < 2) return;
        select(
          ids[(ids.indexOf('terminal:' + active) + 1) % ids.length].slice(9),
        );
      } else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  });
  const removeEditorMarker = (id: string) => {
    useDockStore.setState((s) => {
      const layouts = { ...s.layouts };
      for (const scope of tabs.scopes) {
        if (!panels(layouts[scope]).includes('editor:' + id)) continue;
        const next = removePanel(layouts[scope], 'editor:' + id);
        if (next) layouts[scope] = next;
        else delete layouts[scope];
      }
      return { layouts };
    });
    tabs.prune();
  };
  const finishCloseEditor = (id: string) => {
    removeEditorMarker(id);
    editors.closeGroup(id);
    setClosingEditor(undefined);
    const nextScope = useVaultTabs.getState().active;
    if (!nextScope) setSection('start');
    else {
      const next = panels(useDockStore.getState().layouts[nextScope])[0];
      if (next) focus(next.replace(/^terminal:/, ''));
    }
  };
  const requestCloseEditor = (id: string) => {
    setCloseEditorError('');
    const group = useRemoteEditors.getState().groups[id];
    if (
      group?.files.some((f) => {
        const d = remoteDocuments.files[documentId(f)];
        return d?.dirty || d?.status === 'saving';
      })
    )
      setClosingEditor(id);
    else finishCloseEditor(id);
  };
  const openFile = (file: RemoteRef, mode: 'right' | 'tab') => {
    if (editorId && mode === 'right') {
      editors.open(editorId, file);
      return;
    }
    let id: string;
    if (mode === 'right') {
      id = editors.right[SCOPE] ?? editors.create();
      editors.attach(id, SCOPE);
    } else {
      id = editors.create();
      tabs.open('editor:' + id);
      focus('editor:' + id);
      showWorkspace();
    }
    editors.open(id, file);
  };
  const moveEditor = (id: string, mode: 'right' | 'tab') => {
    if (mode === 'right') {
      editors.detach(id);
      tabs.open('editor:' + id);
      focus('editor:' + id);
      showWorkspace();
      return;
    }
    const scope =
      lastTerminalScope.current &&
      panels(dock.layouts[lastTerminalScope.current]).some((p) =>
        p.startsWith('terminal:'),
      )
        ? lastTerminalScope.current
        : tabs.scopes.find((scope) =>
            panels(dock.layouts[scope]).some((p) => p.startsWith('terminal:')),
          );
    if (!scope) {
      setEditorError(t('先打开一个终端标签，再将编辑器移到右侧。'));
      return;
    }
    removeEditorMarker(id);
    editors.attach(id, scope);
    tabs.activate(scope);
    focus(
      panels(dock.layouts[scope])
        .find((p) => p.startsWith('terminal:'))!
        .slice(9),
    );
    showWorkspace();
  };
  const editorPane = (
    id: string,
    mode: 'right' | 'tab',
    isVisible: boolean,
  ) => (
    <RemoteEditorBoundary
      key={id + mode}
      onClose={() => requestCloseEditor(id)}
    >
      <Suspense
        fallback={<div className="quiet-empty">{t('加载编辑器…')}</div>}
      >
        <RemoteEditorPane
          groupId={id}
          mode={mode}
          visible={isVisible}
          hosts={inventory?.hosts ?? []}
          onMove={() => moveEditor(id, mode)}
          onClose={() => requestCloseEditor(id)}
          onReveal={(file) => {
            setSftpHost(file.hostId);
            setEditorSftpOverride(undefined);
            setFollow(false);
            setTools(false);
            preferences.set({ vaultCollapsed: false });
            setSftpOpen(true);
            setSftpReveal({ ...file, revision: Date.now() });
          }}
          onTerminal={(file) => {
            const host = inventory?.hosts.find((h) => h.id === file.hostId);
            if (host)
              launch(
                {
                  type: 'ssh',
                  hostId: host.id,
                  directory: parentPath(file.path),
                },
                host.name,
                host,
              );
          }}
        />
      </Suspense>
    </RemoteEditorBoundary>
  );
  const launcher = (panel?: string, compact = false) => (
    <TerminalLauncher
      compact={compact}
      focusKey={focusKey}
      hostError={error}
      onSync={() => {
        setPalette(false);
        onSync();
      }}
      onHostAction={(action) => {
        setPalette(false);
        if (action.type === 'add') {
          setGroupFilter('');
          setSection('hosts');
          useOperations.setState({ vaultActive: false });
        }
        hostAction.current?.(action);
      }}
      tabs={all
        .map((item) => item.tab)
        .filter(
          (tab) =>
            !['upload', 'keygen'].includes(statuses[tab.id]?.operation ?? ''),
        )}
      hosts={rankedHosts(inventory?.hosts ?? [], usage)}
      onLaunch={(request, title, host) => {
        setPalette(false);
        launch(request, title, host, panel);
      }}
      onSelect={(id) => {
        setPalette(false);
        select(id);
      }}
      onHosts={() => {
        setPalette(false);
        setGroupFilter('');
        setSection('hosts');
        useOperations.setState({ vaultActive: false });
      }}
    />
  );
  const describe = (panel: string): PanelDescriptor => {
    if (panel.startsWith('editor:'))
      return {
        title: ui('Editor', '编辑器'),
        icon: FileCode2,
        tabless: true,
        content: (active) =>
          editorPane(panel.slice(7), 'tab', active && workspace),
      };
    if (panel.startsWith('picker:'))
      return {
        title: t('新建终端'),
        icon: SquareTerminal,
        content: () => launcher(panel),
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
              focused={active === found.tab.id}
              onBind={(hostId) =>
                store.updateTab(found.owner, found.tab.id, { hostId })
              }
            />
          ),
        }
      : {
          title: t('新建连接'),
          icon: Server,
          content: () => (
            <button
              onClick={() => {
                setSection('hosts');
                useOperations.setState({ vaultActive: false });
              }}
            >
              {t('打开 Hosts 选择连接')}
            </button>
          ),
        };
  };
  const activeStatus = active ? statuses[active] : undefined;
  const toolsAvailable =
    !editingHost &&
    (!!editorFile ||
      (!!activeStatus &&
        ['connected', 'running'].includes(activeStatus.status)));
  const sidebarOpen = toolsAvailable && (sftpOpen || (tools && !editorId));
  const sftpHosts = (inventory?.hosts ?? []).filter(
    (h) =>
      h.id === effectiveSftpHost || all.some(({ tab }) => tab.hostId === h.id),
  );
  const currentHost = inventory?.hosts.find(
    (h) => h.id === selected?.tab.hostId,
  );
  const recent = useRecall((s) => s.recent);
  const [hint, queryHint] = useState('');
  const [confirmFiles, setConfirmFiles] = useState(false);
  useEffect(() => {
    setConfirmFiles(false);
    setSftpOpen(currentHost?.workspace?.sftp === 'auto');
  }, [active]);
  function toggleFiles() {
    if (!sftpOpen && currentHost?.workspace?.sftp === 'off' && !confirmFiles) {
      setConfirmFiles(true);
      return;
    }
    setConfirmFiles(false);
    setSftpOpen(!sftpOpen);
  }
  const addHost = () => {
    setGroupFilter('');
    setSection('hosts');
    useOperations.setState({ vaultActive: false });
    hostAction.current?.({ type: 'add' });
  };
  const links = [
    { id: 'start', label: ui('Desk', '工作台'), icon: LayoutDashboard },
    { id: 'hosts', label: ui('Hosts', '主机'), icon: Server },
    { id: 'keys', label: ui('Keys', '密钥'), icon: KeyRound },
    { id: 'snippets', label: ui('Snippets', '片段'), icon: Braces },
    { id: 'logs', label: ui('Logs', '日志'), icon: FileClock },
  ] as const;
  return (
    <div
      onContextMenu={(e) => e.preventDefault()}
      data-view={section}
      className={`vault-page ${preferences.vaultCollapsed ? 'vault-collapsed' : ''}`}
    >
      <nav className="desk-nav" aria-label={ui('Navigation', '导航')}>
        {links.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            title={label}
            aria-label={label}
            aria-current={section === id ? 'page' : undefined}
            onClick={() => {
              if (id === 'start') addPicker();
              else {
                setGroupFilter('');
                setSection(id);
                useOperations.setState({ vaultActive: false });
              }
            }}
          >
            <Icon size={19} />
            <span>{label}</span>
            {id === 'start' &&
              all.some(({ tab }) => statuses[tab.id]?.unread) && <i />}
          </button>
        ))}
        <button
          title={ui('Nutstore sync', '坚果云同步')}
          aria-label={ui('Nutstore sync', '坚果云同步')}
          onClick={onSync}
        >
          <Cloud size={20} />
          <span>{ui('Sync', '同步')}</span>
        </button>
      </nav>
      <Modal
        open={palette}
        onClose={() => {
          setPalette(false);
          if (workspace && active)
            requestAnimationFrame(() => focusTerminal(active));
        }}
        className="switch-dialog"
        title={ui('Quick connect', '快速连接')}
        description={ui(
          'Search sessions, hosts and commands',
          '搜索会话、主机和命令',
        )}
      >
        {palette && launcher(undefined, true)}
      </Modal>
      <main className="vault-main">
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
            >
              <button
                className="desk-find"
                title={ui('Quick connect', '快速连接') + ' · Ctrl+Shift+P'}
                aria-label={ui('Quick connect', '快速连接')}
                onClick={() => setPalette(true)}
              >
                <Search size={16} />
              </button>
              <div
                className="vault-tab-scroll"
                ref={tabScroll}
                role="tablist"
                aria-label={t('SSH Vault 标签')}
              >
                {tabs.scopes.map((scope) => {
                  const ps = panels(dock.layouts[scope]);
                  const title = ps[0]?.startsWith('picker:')
                    ? ui('New', '新建')
                    : ps.length > 1
                      ? boardName(
                          tabs.scopes
                            .filter((id) => panels(dock.layouts[id]).length > 1)
                            .indexOf(scope),
                        )
                      : describe(ps[0] ?? '').title;
                  const isEditor = ps[0]?.startsWith('editor:');
                  const tabSelected = workspace && SCOPE === scope;
                  const editorDirty =
                    isEditor &&
                    editors.groups[ps[0].slice(7)]?.files.some(
                      (f) => remoteDocuments.files[documentId(f)]?.dirty,
                    );
                  const tabHost = inventory?.hosts.find(
                    (h) =>
                      h.id ===
                      all.find(({ tab }) => 'terminal:' + tab.id === ps[0])?.tab
                        .hostId,
                  );
                  const backgroundActive = ps.some((p) => {
                    const status = statuses[p.replace(/^terminal:/, '')];
                    return (
                      status?.unread &&
                      ['connected', 'running'].includes(status.status)
                    );
                  });
                  return (
                    <div
                      data-connection={
                        statuses[ps[0]?.replace(/^terminal:/, '')]?.status
                      }
                      className={`vault-global-tab ${tabSelected ? 'active' : ''}`}
                      key={scope}
                      data-vault-scope={scope}
                      role="tab"
                      tabIndex={SCOPE === scope ? 0 : -1}
                      aria-selected={tabSelected}
                      aria-label={
                        editorDirty ? title + ' ' + t('· 未保存') : title
                      }
                      title={title}
                      onKeyDown={(e) => {
                        if (e.target !== e.currentTarget) return;
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          activateScope(scope);
                        } else if (
                          !isEditor &&
                          (e.key === 'ContextMenu' ||
                            (e.shiftKey && e.key === 'F10'))
                        ) {
                          e.preventDefault();
                          activateScope(scope);
                          const rect = e.currentTarget.getBoundingClientRect();
                          openTerminalMenu(
                            ps[0],
                            rect.left,
                            rect.bottom,
                            e.currentTarget,
                          );
                        } else focusTab(e);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        activateScope(scope);
                        if (!isEditor)
                          openTerminalMenu(
                            ps[0],
                            e.clientX,
                            e.clientY,
                            e.currentTarget,
                          );
                      }}
                      onPointerDown={(e) => {
                        if (
                          e.button !== 0 ||
                          (e.target as HTMLElement).closest('.global-tab-close')
                        )
                          return;
                        e.preventDefault();
                        const tab = e.currentTarget;
                        tab.focus({ preventScroll: true });
                        tab.setPointerCapture(e.pointerId);
                        const x = e.clientX,
                          y = e.clientY;
                        let moved = false;
                        const panel = ps[0];
                        const dropAt = (event: PointerEvent) => {
                          const element = document.elementFromPoint(
                            event.clientX,
                            event.clientY,
                          );
                          if (
                            element?.closest('.vault-global-tabs') ||
                            ps.length !== 1 ||
                            !panel?.startsWith('terminal:')
                          )
                            return;
                          const group =
                            element?.closest<HTMLElement>('[data-dock-group]');
                          const surface =
                            group ??
                            element?.closest<HTMLElement>('.vault-main');
                          if (!surface) return;

                          const layouts = useDockStore.getState().layouts;
                          const target =
                            group?.dataset.dockScope !== scope &&
                            group?.dataset.dockScope
                              ? group.dataset.dockScope
                              : dragNeighbor(
                                  useVaultTabs.getState().scopes,
                                  scope,
                                  layouts,
                                );
                          const targetTree = target
                            ? layouts[target]
                            : undefined;
                          if (
                            !target ||
                            !targetTree ||
                            !panels(targetTree).some((p) =>
                              p.startsWith('terminal:'),
                            )
                          )
                            return;
                          const rect = surface.getBoundingClientRect();
                          const edge = dockEdge(
                            rect,
                            event.clientX,
                            event.clientY,
                          );
                          return {
                            target,
                            groupId:
                              target === group?.dataset.dockScope
                                ? group.dataset.dockGroup!
                                : groups(targetTree)[0].id,
                            edge: edge === 'center' ? ('right' as const) : edge,
                            preview: group,
                          };
                        };
                        const move = (event: PointerEvent) => {
                          if (
                            !moved &&
                            Math.hypot(event.clientX - x, event.clientY - y) < 8
                          )
                            return;
                          moved = true;
                          const dest = dropAt(event);
                          useDockDrag.setState({
                            drag: dest?.preview
                              ? {
                                  scope: dest.preview.dataset.dockScope!,
                                  target: dest.preview.dataset.dockGroup!,
                                  panel,
                                  edge: dest.edge,
                                }
                              : undefined,
                          });
                        };
                        const cleanup = () => {
                          tab.removeEventListener('pointermove', move);
                          tab.removeEventListener('pointerup', up);
                          tab.removeEventListener(
                            'lostpointercapture',
                            cleanup,
                          );
                          useDockDrag.setState({ drag: undefined });
                        };
                        const up = (event: PointerEvent) => {
                          cleanup();
                          if (!moved) {
                            activateScope(scope);
                            return;
                          }
                          const target = document
                            .elementFromPoint(event.clientX, event.clientY)
                            ?.closest<HTMLElement>('[data-vault-scope]')
                            ?.dataset.vaultScope;
                          if (target && target !== scope) {
                            tabs.reorder(scope, target);
                            return;
                          }
                          const dest = dropAt(event);
                          if (
                            dest &&
                            tabs.merge(
                              scope,
                              panel,
                              dest.target,
                              dest.groupId,
                              dest.edge,
                            )
                          ) {
                            showWorkspace();
                            focus(panel.replace(/^terminal:/, ''));
                          }
                        };
                        tab.addEventListener('pointermove', move);
                        tab.addEventListener('pointerup', up);
                        tab.addEventListener('lostpointercapture', cleanup);
                      }}
                    >
                      <span className="terminal-tab-icon">
                        {isEditor ? (
                          <FileCode2 size={15} />
                        ) : ps.length > 1 ? (
                          <PanelsTopLeft size={15} />
                        ) : (
                          <HostIcon
                            host={tabHost}
                            local={!tabHost && !ps[0]?.startsWith('picker:')}
                            size={15}
                          />
                        )}
                        {backgroundActive &&
                          !(workspace && SCOPE === scope) && (
                            <i className="terminal-activity-dot" />
                          )}
                      </span>
                      <span className="vault-tab-label">
                        {title}
                        {editorDirty ? ' •' : ''}
                      </span>
                      <button
                        className="global-tab-close"
                        aria-label={t('关闭 {0}', title)}
                        onClick={() => {
                          requestClose(ps);
                          requestAnimationFrame(() => {
                            if (document.activeElement !== document.body)
                              return;
                            const next =
                              tabScroll.current?.querySelector<HTMLElement>(
                                '[role="tab"][tabindex="0"]',
                              ) ??
                              tabScroll.current?.parentElement?.querySelector<HTMLElement>(
                                '.vault-global-add',
                              );
                            next?.focus();
                          });
                        }}
                      >
                        <X size={12} />
                      </button>
                    </div>
                  );
                })}
              </div>
              {workspace && active && !editorId && (
                <>
                  <button
                    className="launcher-action"
                    title={t('垂直拆分终端（左右）') + ' · Ctrl+Shift+D'}
                    aria-label={t('垂直拆分终端（左右）')}
                    onClick={() => duplicate('terminal:' + active, 'right')}
                  >
                    <Columns2 size={16} />
                  </button>
                  <button
                    className="launcher-action"
                    title={t('水平拆分终端（上下）') + ' · Ctrl+Shift+E'}
                    aria-label={t('水平拆分终端（上下）')}
                    onClick={() => duplicate('terminal:' + active, 'bottom')}
                  >
                    <Rows2 size={16} />
                  </button>
                </>
              )}
              <button
                className="vault-global-add"
                aria-label={t('新建终端')}
                title={t('新建终端') + ' · Ctrl+Shift+T'}
                onClick={addPicker}
              >
                <Plus size={16} />
              </button>
              {workspace && toolsAvailable && (
                <button
                  className="vault-sidebar-toggle"
                  aria-label={t('切换侧边栏')}
                  title={ui('Sidebar', '侧栏')}
                  aria-pressed={sidebarOpen}
                  onClick={() => {
                    preferences.set({ vaultCollapsed: false });
                    toggleFiles();
                  }}
                >
                  <FolderOpen size={16} />
                </button>
              )}
            </div>,
            topbar,
          )}
        {section === 'start' && launcher()}
        <div
          className="vault-library-content"
          hidden={workspace || section === 'start'}
        >
          <HostManager
            actionRef={hostAction}
            onGroup={setGroupFilter}
            onSync={onSync}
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
            groupFilter={groupFilter}
            refresh={refresh}
            onLaunch={launch}
          />
          {librarySection.current === 'snippets' ? (
            <Snippets onSelect={select} />
          ) : librarySection.current === 'logs' ? (
            <VaultLogs inventory={inventory} />
          ) : null}
        </div>
        <div className="vault-session-workspace" hidden={!workspace || !tree}>
          <div className="vault-session-body">
            <div
              className="work-folds"
              hidden={preferences.vaultCollapsed}
              style={{ width: preferences.sftpWidth }}
            >
              <details open>
                <summary>
                  主机{' '}
                  <button
                    onClick={(e) => {
                      e.preventDefault();
                      addHost();
                    }}
                  >
                    ＋ 新增主机
                  </button>
                </summary>
                {rankedHosts(inventory?.hosts ?? [], usage).map((h) => (
                  <div className="host-shortcut" key={h.id}>
                    <button
                      className={currentHost?.id === h.id ? 'picked' : ''}
                      title={h.target}
                      onClick={() =>
                        hostAction.current?.({ type: 'connect', host: h })
                      }
                    >
                      <Server size={14} />
                      {h.name}
                    </button>
                    <button
                      title="服务端托管"
                      onClick={() =>
                        hostAction.current?.({ type: 'tmux', host: h })
                      }
                    >
                      tmux
                    </button>
                    <button
                      aria-label={'编辑 ' + h.name}
                      onClick={() => {
                        setSection('hosts');
                        useOperations.setState({ vaultActive: false });
                        window.dispatchEvent(
                          new CustomEvent('rovide:edit-host', { detail: h.id }),
                        );
                      }}
                    >
                      ···
                    </button>
                  </div>
                ))}
              </details>
              <details open>
                <summary>
                  任务{' '}
                  <button
                    onClick={(e) => {
                      e.preventDefault();
                      addPicker();
                    }}
                  >
                    ＋ 新建
                  </button>
                </summary>
                {all.map(({ tab }) => (
                  <button
                    key={tab.id}
                    className={active === tab.id ? 'picked' : ''}
                    onClick={() => select(tab.id)}
                  >
                    <SquareTerminal size={14} />
                    {tab.title}
                  </button>
                ))}
              </details>
              <button
                className="fold-title"
                aria-expanded={sftpOpen}
                disabled={!toolsAvailable}
                onClick={toggleFiles}
              >
                {sftpOpen ? '▾' : '▸'}　资源管理器 · SFTP
              </button>
              {confirmFiles && (
                <button onClick={toggleFiles}>本次启用 SFTP</button>
              )}
              <div
                className="vault-sftp-wrap"
                hidden={!toolsAvailable || !sftpOpen}
              >
                <div className="vault-sidebar-body" hidden={!sftpOpen}>
                  <SftpExplorer
                    reveal={sftpReveal}
                    onOpenFile={(file) => openFile(file, file.mode)}
                    onOpenVSCode={(hostId, path) =>
                      void backend
                        .openVSCode(hostId, path)
                        .catch((e) => setEditorError(String(e)))
                    }
                    hosts={sftpHosts}
                    hostId={effectiveSftpHost}
                    visible={workspace && toolsAvailable && sftpOpen}
                    follow={editorFile ? !editorOverride : follow}
                    focusRevision={editorFile ? 0 : focusRevision}
                    cwd={
                      editorFile && !editorOverride
                        ? parentPath(editorFile.path)
                        : follow
                          ? activeStatus?.cwd
                          : undefined
                    }
                    terminalId={
                      !editorFile && follow ? (active ?? undefined) : undefined
                    }
                    onFollow={() => {
                      if (editorFile) {
                        setEditorSftpOverride(
                          editorOverride
                            ? undefined
                            : {
                                fileId: documentId(editorFile),
                                hostId: effectiveSftpHost!,
                              },
                        );
                        return;
                      }
                      setFollow(!follow);
                      if (!follow) setSftpHost(selected?.tab.hostId);
                    }}
                    onHost={(id) => {
                      if (editorFile) {
                        setEditorSftpOverride({
                          fileId: documentId(editorFile),
                          hostId: id,
                        });
                        return;
                      }
                      setSftpHost(id);
                      setFollow(false);
                    }}
                  />
                </div>
              </div>
              {!editorId && (
                <button
                  className="fold-title"
                  aria-expanded={tools}
                  onClick={() => snippetGuard.request(() => setTools(!tools))}
                >
                  {tools ? '▾' : '▸'}　命令片段
                </button>
              )}
              {tools && !editorId && (
                <div className="vault-sidebar-body">
                  <TerminalTools
                    terminalId={active ?? undefined}
                    onDirty={setSnippetDirty}
                  />
                </div>
              )}

              <details className="commands">
                <summary>
                  命令历史与提示{' '}
                  <button
                    onClick={(e) => {
                      e.preventDefault();
                      useRecall.setState({ recent: [] });
                    }}
                  >
                    清空
                  </button>
                </summary>
                <input
                  type="search"
                  placeholder="搜索常用命令 · 仅填入"
                  value={hint}
                  onChange={(e) => queryHint(e.target.value)}
                />
                {[...new Set([...recent, ...suggestions])]
                  .filter((c) => c.includes(hint))
                  .map((c) => (
                    <button
                      key={c}
                      disabled={!toolsAvailable || !active || !!editorId}
                      onClick={() => {
                        try {
                          if (active) pasteSnippet(active, c);
                        } catch (e) {
                          setEditorError(String(e));
                        }
                      }}
                    >
                      {recent.includes(c) ? '↺' : '＋'} {c}
                    </button>
                  ))}
              </details>
              <div className="fold-bottom">
                {links
                  .filter((l) => l.id !== 'start')
                  .map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      onClick={() => {
                        setSection(id);
                        useOperations.setState({ vaultActive: false });
                      }}
                    >
                      <Icon size={15} />
                      {label}
                    </button>
                  ))}
              </div>
            </div>
            {!preferences.vaultCollapsed && (
              <ResizeHandle
                measureSibling
                value={preferences.sftpWidth}
                onChange={(sftpWidth) => preferences.set({ sftpWidth })}
                label="调整侧栏"
                min={216}
                max={520}
              />
            )}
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
                  visible={workspace}
                  onPanelFocus={(panel) =>
                    focus(panel.replace(/^terminal:/, ''))
                  }

                  onTabMenu={openTerminalMenu}
                  onClose={closePanel}
                />
              )}
            </div>
            {!editorId && rightEditor && (
              <>
                <ResizeHandle
                  value={editors.width}
                  onChange={editors.setWidth}
                  min={260}
                  max={1200}
                  reverse
                  measureSibling
                  label={t('调整远程编辑器宽度')}
                />
                <div
                  className="vault-remote-editor-side"
                  style={{ width: editors.width }}
                >
                  {editorPane(rightEditor, 'right', workspace)}
                </div>
              </>
            )}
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
                      persistentSession: all.find(
                        (item) => item.tab.id === editingTerminal,
                      )?.tab.persistentSession,
                    });
                  else if (connect)
                    launch({ type: 'ssh', hostId: h.id }, h.name, h);
                }}
              />
            )}
          </div>
        </div>
      </main>
      <Modal
        title={
          closingPanels.length > 1
            ? ui(
                'Close ' + closingPanels.length + ' panes?',
                '关闭这 ' + closingPanels.length + ' 个窗格？',
              )
            : ui('Close terminal?', '关闭终端？')
        }
        description={ui(
          'Background sessions stay in the sidebar. Closing stops local shells and disconnects SSH. Remote tmux sessions keep running.',
          '后台会话可从侧栏找回。关闭会结束本地进程或断开 SSH，远程 tmux 会话会继续运行。',
        )}
        open={closingPanels.length > 0}
        onClose={() => setClosingPanels([])}
      >
        <div className="dialog-actions">
          <Button variant="ghost" onClick={() => setClosingPanels([])}>
            {t('取消')}
          </Button>
          <Button variant="outline" onClick={() => finishClosing(false)}>
            {ui('Close terminal', '关闭终端')}
          </Button>
          <Button onClick={() => finishClosing(true)}>
            {ui('Keep running', '放到后台')}
          </Button>
        </div>
      </Modal>
      <Modal
        title={ui('Quit Rovide?', '退出 Rovide？')}
        description={ui(
          'Quitting ends ' +
            liveCount +
            ' live connections or local shells, including background sessions. Remote tmux sessions stay on the server.',
          '退出会关闭全部 ' +
            liveCount +
            ' 个终端，包括后台终端。远程 tmux 会话会保留在服务器上。',
        )}
        open={confirmExit}
        onClose={() => setConfirmExit(false)}
      >
        <div className="dialog-actions">
          <Button variant="outline" onClick={() => setConfirmExit(false)}>
            {t('取消')}
          </Button>
          <Button
            onClick={() => {
              setConfirmExit(false);
              setCloseEditorError('');
              if (
                Object.values(remoteDocuments.files).some(
                  (d) => d.dirty || d.status === 'saving',
                )
              )
                setClosingApp(true);
              else void finishCloseApp();
            }}
          >
            {t('退出')}
          </Button>
        </div>
      </Modal>
      <Modal
        title={t('编辑器')}
        description=""
        open={!!editorError}
        onClose={() => setEditorError('')}
      >
        <p>{editorError}</p>
      </Modal>
      <Modal
        title={t('保存未保存的修改？')}
        description={
          closingApp
            ? t('退出应用前处理所有修改。')
            : t('关闭编辑器前处理修改。')
        }
        open={!!closingEditor || closingApp}
        onClose={() => {
          if (!editorBusy) {
            setClosingEditor(undefined);
            setClosingApp(false);
          }
        }}
      >
        <div className="dialog-actions">
          <Button
            variant="ghost"
            disabled={editorBusy}
            onClick={() => {
              setClosingEditor(undefined);
              setClosingApp(false);
            }}
          >
            {t('取消')}
          </Button>
          <Button
            variant="outline"
            disabled={
              editorBusy ||
              Object.values(remoteDocuments.files).some(
                (d) => d.status === 'saving',
              )
            }
            onClick={() => {
              if (closingApp) {
                void finishCloseApp();
              } else if (closingEditor) finishCloseEditor(closingEditor);
            }}
          >
            {t('放弃')}
          </Button>
          <Button
            disabled={
              editorBusy ||
              Object.values(remoteDocuments.files).some(
                (d) => d.status === 'saving',
              )
            }
            onClick={async () => {
              setEditorBusy(true);
              const refs = closingApp
                ? Object.values(remoteDocuments.files)
                    .filter((d) => d.dirty)
                    .map((d) => d.id)
                : (editors.groups[closingEditor!]?.files ?? [])
                    .map(documentId)
                    .filter((id) => remoteDocuments.files[id]?.dirty);
              let success = true;
              for (const id of refs)
                if (!(await remoteDocuments.save(id))) success = false;
              setEditorBusy(false);
              success =
                success &&
                refs.every(
                  (id) => !useRemoteDocuments.getState().files[id]?.dirty,
                );
              if (success) {
                if (closingApp) await finishCloseApp();
                else if (closingEditor) finishCloseEditor(closingEditor);
              } else
                setCloseEditorError(
                  t('部分文件保存失败或存在冲突，请取消关闭并在编辑器中处理。'),
                );
            }}
          >
            {editorBusy ? t('保存中…') : t('保存并关闭')}
          </Button>
        </div>
        {closeEditorError && <p className="inline-error">{closeEditorError}</p>}
      </Modal>
      {snippetGuard.confirmation}
      {menu && (
        <>
          <button
            className="menu-dismiss"
            aria-label={t('关闭终端菜单')}
            onClick={dismissTerminalMenu}
          />
          <div
            ref={terminalMenuRef}
            className="terminal-context-menu"
            role="menu"
            onKeyDown={(e) => navigateMenu(e, dismissTerminalMenu)}
            style={{ left: menu.x, top: menu.y }}
          >
            {[
              { label: t('重复终端'), run: () => duplicate(menu.panel) },
              {
                label: t('水平拆分终端（上下）'),
                run: () => duplicate(menu.panel, 'bottom'),
              },
              {
                label: t('垂直拆分终端（左右）'),
                run: () => duplicate(menu.panel, 'right'),
              },
              {
                label: t('重命名'),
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
              { label: t('关闭标签页'), run: () => closePanel(menu.panel) },
            ].map((item) => (
              <button
                key={item.label}
                role="menuitem"
                disabled={
                  !menu.panel.startsWith('terminal:') &&
                  item.label !== t('关闭标签页')
                }
                onClick={() => {
                  dismissTerminalMenu();
                  item.run();
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
        </>
      )}
      <Modal
        title={t('重命名终端')}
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
            {t('终端名称')}
            <input
              required
              maxLength={120}
              value={terminalName}
              onChange={(e) => setTerminalName(e.target.value)}
            />
          </label>
          <div className="dialog-actions">
            <Button type="submit">{t('保存')}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
