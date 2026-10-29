import { useEffect, useState } from 'react';
import {
  Braces,
  FileClock,
  KeyRound,
  Layers3,
  Server,
  SquareTerminal,
  PanelLeftClose,
  PanelLeftOpen,
  History,
  Search,
} from 'lucide-react';
import { useOperations } from '../lib/operations';
import { HostManager } from './HostManager';
import { TerminalView, TerminalTabInfo } from './TerminalView';
import { Modal } from './Modal';
import { Button } from './ui/button';
import { DockLayout, type PanelDescriptor } from './DockLayout';
import { ResizeHandle } from './ResizeHandle';
import { SftpExplorer } from './SftpExplorer';
import { Snippets, VaultLogs } from './VaultTools';
import { TerminalTools } from './TerminalTools';
import { useAppStore, type WorkTab } from '../lib/store';
import { useDockStore } from '../lib/dock-store';
import {
  group,
  groups,
  panelGroup,
  removePanel,
  movePanel,
  type Edge,
} from '../lib/dock';
import { usePreferences, useVaultData } from '../lib/ui-store';
import { disposeTerminal, useTerminalStatus } from '../lib/terminal-runtime';
import { rankedHosts } from '../lib/terminal-context';
import {
  desktop,
  type Host,
  type HostInventory,
  type TerminalRequest,
} from '../lib/backend';
const SCOPE = '__vault_terminals';
type Section = 'hosts' | 'terminal' | 'keys' | 'snippets' | 'logs';
export function Vault({
  visible,
  inventory,
  error,
  refresh,
  onLaunch,
}: {
  visible: boolean;
  inventory?: HostInventory;
  error: string;
  refresh: () => Promise<void>;
  onLaunch: (request: TerminalRequest, title: string, host?: Host) => string;
}) {
  const [section, setSection] = useState<Section>('hosts');
  const [active, setActive] = useState<string | null>(null);
  const [sftpHost, setSftpHost] = useState<string>();
  const [follow, setFollow] = useState(true);
  const [focusRevision, setFocusRevision] = useState(0);
  const [tools, setTools] = useState(false);
  const [closing, setClosing] = useState<{
    owner: string;
    tab: WorkTab;
  } | null>(null);
  const [menu, setMenu] = useState<{
    panel: string;
    x: number;
    y: number;
  } | null>(null);
  const [renaming, setRenaming] = useState<string>();
  const [terminalName, setTerminalName] = useState('');
  const [query, setQuery] = useState('');
  const store = useAppStore(),
    dock = useDockStore(),
    preferences = usePreferences();
  const statuses = useTerminalStatus((s) => s.sessions);
  const usage = useVaultData((s) => s.hostUsage);
  const all = Object.entries(store.layouts).flatMap(([owner, l]) =>
    l.tabs.filter((t) => t.kind === 'terminal').map((tab) => ({ owner, tab })),
  );
  const selected = all.find(({ tab }) => tab.id === active);
  const tree = dock.layouts[SCOPE];
  const workspace = section === 'terminal';
  const setTree = (next: import('../lib/dock').DockNode) =>
    useDockStore.setState((s) => ({
      layouts: { ...s.layouts, [SCOPE]: next },
    }));
  const focus = (id: string) => {
    setFocusRevision((v) => v + 1);
    const item = Object.entries(useAppStore.getState().layouts)
      .flatMap(([owner, l]) => l.tabs.map((tab) => ({ owner, tab })))
      .find(({ tab }) => tab.id === id);
    setActive(id.startsWith('picker:') ? null : id);
    if (follow) setSftpHost(item?.tab.hostId);
    useOperations.setState({
      vaultHostId: item?.tab.hostId,
      vaultTerminalId: item?.tab.id,
    });
  };
  const showWorkspace = () => {
    setSection('terminal');
    useOperations.setState({ vaultActive: true });
    const current = useDockStore.getState().layouts[SCOPE];
    if (!current) setTree(group(['picker:initial']));
    else if (panelGroup(current, 'vault:empty'))
      setTree(removePanel(current, 'vault:empty') ?? group(['picker:initial']));
  };
  const select = (id: string) => {
    const current = useDockStore.getState().layouts[SCOPE];
    const panel = `terminal:${id}`,
      present = current && panelGroup(current, panel);
    if (present) dock.activate(SCOPE, present.id, panel);
    else if (current) dock.open(SCOPE, panel, 'main');
    else setTree(group([panel]));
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
  const addPicker = (groupId: string) => {
    const id = `picker:${crypto.randomUUID()}`;
    if (tree) setTree(movePanel(tree, id, groupId, 'center'));
    focus(id);
  };
  const remove = (owner: string, tab: WorkTab) => {
    disposeTerminal(tab.id);
    store.closeTab(owner, tab.id);
    for (const scope of Object.keys(useDockStore.getState().layouts)) {
      if (scope === SCOPE)
        setTree(
          removePanel(
            useDockStore.getState().layouts[scope],
            `terminal:${tab.id}`,
          ) ?? group([`picker:${crypto.randomUUID()}`]),
        );
      else dock.close(scope, `terminal:${tab.id}`);
    }
    if (active === tab.id)
      focus(
        groups(useDockStore.getState().layouts[SCOPE])[0]?.active.replace(
          /^terminal:/,
          '',
        ) ?? '',
      );
  };
  const closePanel = (panel: string) => {
    if (panel.startsWith('picker:')) {
      if (tree) {
        const next = removePanel(tree, panel);
        setTree(next ?? group([`picker:${crypto.randomUUID()}`]));
        if (next) focus(groups(next)[0].active.replace(/^terminal:/, ''));
      }
      return;
    }
    const found = all.find(({ tab }) => `terminal:${tab.id}` === panel);
    if (!found) return;
    if (
      ['connecting', 'connected', 'running'].includes(
        statuses[found.tab.id]?.status,
      )
    )
      setClosing(found);
    else remove(found.owner, found.tab);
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
    setTree(
      movePanel(current, `terminal:${id}`, destination.id, edge ?? 'center'),
    );
    focus(id);
  };
  const describe = (panel: string): PanelDescriptor => {
    if (panel.startsWith('picker:'))
      return {
        title: '新建连接',
        icon: Server,
        content: () => (
          <div className="terminal-host-picker">
            <h2>连接到主机</h2>
            <div className="picker-search">
              <Search size={16} />
              <input
                aria-label="搜索 SSH 连接"
                placeholder="搜索名称、地址或标签"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <div className="picker-hosts">
              {rankedHosts(inventory?.hosts ?? [], usage)
                .filter((h) =>
                  `${h.name} ${h.target} ${(h.tags ?? []).join(' ')}`
                    .toLowerCase()
                    .includes(query.toLowerCase()),
                )
                .map((h) => (
                  <button
                    disabled={!desktop}
                    key={h.id}
                    onClick={() =>
                      launch({ type: 'ssh', hostId: h.id }, h.name, h, panel)
                    }
                  >
                    <Server size={20} />
                    <span>
                      <strong>{h.name}</strong>
                      <small>
                        {h.username ? `${h.username}@` : ''}
                        {h.target}
                      </small>
                    </span>
                    {!!usage[h.id]?.count && (
                      <small>常用 · {usage[h.id].count}</small>
                    )}
                  </button>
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
            <TerminalTabInfo
              tab={found.tab}
              host={inventory?.hosts.find((h) => h.id === found.tab.hostId)}
              visible={visible && workspace}
              onBind={(hostId) =>
                store.updateTab(found.owner, found.tab.id, { hostId })
              }
            />
          ),
          content: (shown) => (
            <TerminalView
              embeddedHeader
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
  const sftpHosts = (inventory?.hosts ?? []).filter(
    (h) => h.id === sftpHost || all.some(({ tab }) => tab.hostId === h.id),
  );
  return (
    <div
      className={`vault-page ${preferences.vaultCollapsed ? 'vault-collapsed' : ''}`}
      style={{ display: visible ? 'flex' : 'none' }}
    >
      <aside
        className="vault-sidebar"
        style={{
          width: preferences.vaultCollapsed ? 54 : preferences.vaultWidth,
        }}
      >
        <button
          className="vault-collapse"
          aria-label={
            preferences.vaultCollapsed ? '展开 Vault 侧栏' : '收起 Vault 侧栏'
          }
          title={preferences.vaultCollapsed ? '展开侧栏' : '收起侧栏'}
          onClick={() =>
            preferences.set({ vaultCollapsed: !preferences.vaultCollapsed })
          }
        >
          <Layers3 size={20} />
          {!preferences.vaultCollapsed && <strong>本地 Vault</strong>}
          {preferences.vaultCollapsed ? (
            <PanelLeftOpen size={13} />
          ) : (
            <PanelLeftClose size={15} />
          )}
        </button>
        <nav className="vault-navigation" aria-label="Vault 导航">
          {[
            { id: 'terminal', label: '终端', icon: SquareTerminal },
            { id: 'hosts', label: 'Hosts', icon: Server },
            { id: 'keys', label: 'Keychain', icon: KeyRound },
            { id: 'snippets', label: 'Snippets', icon: Braces },
            { id: 'logs', label: 'Logs', icon: FileClock },
          ].map((item) => (
            <button
              key={item.id}
              aria-label={item.label}
              title={item.label}
              className={section === item.id ? 'selected' : ''}
              onClick={() => {
                if (item.id === 'terminal') {
                  showWorkspace();
                  if (!active && tree)
                    focus(groups(tree)[0].active.replace(/^terminal:/, ''));
                } else {
                  setSection(item.id as Section);
                  useOperations.setState({ vaultActive: false });
                }
              }}
            >
              <item.icon size={18} />
              {!preferences.vaultCollapsed && item.label}
            </button>
          ))}
        </nav>
        <div className="vault-sidebar-space" />
        {!preferences.vaultCollapsed && (
          <div
            className="vault-device-location"
            title={inventory?.appConfigPath}
          >
            <Layers3 size={12} />
            本机配置
          </div>
        )}
      </aside>
      {!preferences.vaultCollapsed && (
        <ResizeHandle
          value={preferences.vaultWidth}
          onChange={(vaultWidth) => preferences.set({ vaultWidth })}
          label="调整 Vault 侧栏宽度"
        />
      )}
      <main className="vault-main">
        <div className="vault-library-content" hidden={workspace}>
          {section === 'hosts' || section === 'keys' ? (
            <HostManager
              section={section}
              inventory={inventory}
              error={error}
              groupFilter=""
              refresh={refresh}
              onLaunch={launch}
            />
          ) : section === 'snippets' ? (
            <Snippets onSelect={select} />
          ) : (
            <VaultLogs />
          )}
        </div>
        <div className="vault-session-workspace" hidden={!workspace}>
          <div className="vault-session-body">
            <div className="vault-terminal-dock">
              {tree && (
                <DockLayout
                  scope={SCOPE}
                  tree={tree}
                  describe={describe}
                  visible={visible && workspace}
                  onPanelFocus={(panel) =>
                    focus(panel.replace(/^terminal:/, ''))
                  }
                  onAdd={addPicker}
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
            <ResizeHandle
              value={preferences.sftpWidth}
              onChange={(sftpWidth) => preferences.set({ sftpWidth })}
              label="调整 SFTP 宽度"
              min={220}
              max={650}
              reverse
            />
            <div
              className="vault-sftp-wrap"
              style={{ width: preferences.sftpWidth }}
            >
              <SftpExplorer
                hosts={sftpHosts}
                hostId={sftpHost}
                visible={visible && workspace}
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
              <TerminalTools
                hostId={selected?.tab.hostId}
                terminalId={active ?? undefined}
                onClose={() => setTools(false)}
              />
            )}
            <div className="vault-tools-rail">
              <button
                aria-label="历史命令与 Snippets"
                title="历史命令与 Snippets"
                aria-pressed={tools}
                onClick={() => setTools(!tools)}
              >
                <History size={17} />
              </button>
            </div>
          </div>
        </div>
      </main>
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
      <Modal
        title="关闭终端？"
        description="普通 PTY 将结束；远端 tmux 进程遵循其自身生命周期。"
        open={!!closing}
        onClose={() => setClosing(null)}
      >
        <div className="dialog-actions">
          <Button variant="outline" onClick={() => setClosing(null)}>
            取消
          </Button>
          <Button
            onClick={() => {
              if (closing) remove(closing.owner, closing.tab);
              setClosing(null);
            }}
          >
            断开并关闭
          </Button>
        </div>
      </Modal>
    </div>
  );
}
