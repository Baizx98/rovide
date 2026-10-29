import { useOperations } from '../lib/operations';
import { useState } from 'react';
import {
  Braces,
  FileClock,
  KeyRound,
  Layers3,
  Server,
  SquareTerminal,
  Pencil,
  Columns3,
  Plus,
} from 'lucide-react';
import { HostManager } from './HostManager';
import { TerminalView } from './TerminalView';
import { Modal } from './Modal';
import { Button } from './ui/button';
import { DockLayout, type PanelDescriptor } from './DockLayout';
import { ResizeHandle } from './ResizeHandle';
import { SftpExplorer } from './SftpExplorer';
import { Snippets, VaultLogs } from './VaultTools';
import { useAppStore, GLOBAL, type WorkTab } from '../lib/store';
import { useDockStore } from '../lib/dock-store';
import { group, panelGroup, removePanel } from '../lib/dock';
import {
  terminalPreset,
  presetCount,
  type TerminalPreset,
} from '../lib/vault-layout';
import { usePreferences } from '../lib/ui-store';
import { disposeTerminal, useTerminalStatus } from '../lib/terminal-runtime';
import {
  desktop,
  type Host,
  type HostInventory,
  type TerminalRequest,
} from '../lib/backend';
const SCOPE = '__vault_terminals';
type Section = 'hosts' | 'keys' | 'snippets' | 'logs';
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
  const [section, setSection] = useState<Section>('hosts'),
    [workspace, setWorkspace] = useState(false),
    [active, setActive] = useState<string | null>(null),
    [sftpHost, setSftpHost] = useState<string>(),
    [follow, setFollow] = useState(true),
    [closing, setClosing] = useState<{ owner: string; tab: WorkTab } | null>(
      null,
    );
  const [renaming, setRenaming] = useState(false),
    [terminalName, setTerminalName] = useState('');
  const store = useAppStore(),
    dock = useDockStore(),
    preferences = usePreferences(),
    statuses = useTerminalStatus((s) => s.sessions);
  const all = Object.entries(store.layouts).flatMap(([owner, l]) =>
    l.tabs.filter((t) => t.kind === 'terminal').map((tab) => ({ owner, tab })),
  );
  const own = all.filter(
    ({ owner, tab }) =>
      owner === GLOBAL &&
      tab.environmentKind !== 'local' &&
      tab.environmentKind !== 'wsl',
  );
  const selected = all.find(({ tab }) => tab.id === active),
    tabs =
      selected && !own.some(({ tab }) => tab.id === selected.tab.id)
        ? [...own, selected]
        : own;
  const connections = all.filter(
    ({ tab }) =>
      statuses[tab.id]?.operation === 'ssh' &&
      ['connecting', 'connected'].includes(statuses[tab.id]?.status),
  );
  const setTree = (
    tree: ReturnType<typeof group> | import('../lib/dock').DockNode,
  ) =>
    useDockStore.setState((s) => ({
      layouts: { ...s.layouts, [SCOPE]: tree },
    }));
  const focus = (id: string) => {
    const item = all.find(({ tab }) => tab.id === id);
    setActive(id);
    if (follow) setSftpHost(item?.tab.hostId);
    useOperations.setState({ vaultHostId: item?.tab.hostId });
  };
  const select = (id: string) => {
    const tree = useDockStore.getState().layouts[SCOPE];
    const panel = `terminal:${id}`,
      present = tree && panelGroup(tree, panel);
    if (present) dock.activate(SCOPE, present.id, panel);
    else if (tree && !panelGroup(tree, 'vault:empty'))
      dock.open(SCOPE, panel, 'main');
    else setTree(group([panel]));
    focus(id);
    setWorkspace(true);
    useOperations.setState({ vaultActive: true });
  };
  const launch = (request: TerminalRequest, title: string, host?: Host) => {
    const id = onLaunch(request, title, host);
    select(id);
    if (request.type === 'ssh') {
      setSftpHost(request.hostId);
      useOperations.setState({ vaultHostId: request.hostId });
      setFollow(true);
    }
    return id;
  };
  const arrange = (preset: TerminalPreset) => {
    const host = inventory?.hosts.find((h) => h.id === selected?.tab.hostId);
    const ids = [
      ...(active ? [active] : []),
      ...tabs.map(({ tab }) => tab.id).filter((id) => id !== active),
    ];
    while (ids.length < presetCount(preset) && host)
      ids.push(onLaunch({ type: 'ssh', hostId: host.id }, host.name, host));
    setTree(terminalPreset(ids, preset));
    setWorkspace(true);
    useOperations.setState({ vaultActive: true });
  };
  const remove = (owner: string, tab: WorkTab) => {
    disposeTerminal(tab.id);
    store.closeTab(owner, tab.id);
    for (const scope of Object.keys(useDockStore.getState().layouts)) {
      if (scope === SCOPE) {
        const tree = useDockStore.getState().layouts[scope];
        setTree(
          removePanel(tree, `terminal:${tab.id}`) ?? group(['vault:empty']),
        );
      } else dock.close(scope, `terminal:${tab.id}`);
    }
    if (active === tab.id) {
      const next = tabs.find(({ tab: t }) => t.id !== tab.id);
      if (next) {
        setActive(next.tab.id);
        if (follow) setSftpHost(next.tab.hostId);
        useOperations.setState({ vaultHostId: next.tab.hostId });
      } else {
        setActive(null);
        setWorkspace(false);
        useOperations.setState({ vaultActive: false, vaultHostId: undefined });
      }
    }
  };
  const close = (owner: string, tab: WorkTab) => {
    if (
      ['connecting', 'connected', 'running'].includes(statuses[tab.id]?.status)
    ) {
      setClosing({ owner, tab });
      return;
    }
    remove(owner, tab);
  };
  const describe = (panel: string): PanelDescriptor => {
    const found = all.find(({ tab }) => `terminal:${tab.id}` === panel);
    return found
      ? {
          title: found.tab.title,
          icon: SquareTerminal,
          content: (shown) => (
            <TerminalView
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
          title: '终端',
          icon: SquareTerminal,
          closable: false,
          content: () => <div className="quiet-empty">从 Hosts 选择连接</div>,
        };
  };
  const sftpHosts = (inventory?.hosts ?? []).filter(
    (h) =>
      h.id === sftpHost ||
      tabs.some(
        ({ tab }) =>
          tab.hostId === h.id &&
          (tab.environmentKind === 'ssh' ||
            statuses[tab.id]?.operation === 'ssh'),
      ),
  );
  const tree = dock.layouts[SCOPE];
  return (
    <div className="vault-page" style={{ display: visible ? 'flex' : 'none' }}>
      <aside
        className="vault-sidebar"
        style={{ width: preferences.vaultWidth }}
      >
        <div className="vault-identity">
          <span>
            <Layers3 size={20} />
          </span>
          <div>
            <strong>本地 Vault</strong>
            <small>此设备</small>
          </div>
        </div>
        <nav className="vault-navigation" aria-label="Vault 导航">
          {(
            [
              { id: 'hosts', label: 'Hosts', icon: Server },
              { id: 'keys', label: 'Keychain', icon: KeyRound },
              { id: 'snippets', label: 'Snippets', icon: Braces },
              { id: 'logs', label: 'Logs', icon: FileClock },
            ] as const
          ).map((item) => (
            <button
              className={!workspace && section === item.id ? 'selected' : ''}
              key={item.id}
              onClick={() => {
                setSection(item.id);
                setWorkspace(false);
                useOperations.setState({ vaultActive: false });
              }}
            >
              <item.icon size={16} />
              {item.label}
              {item.id === 'hosts' && (
                <span>{inventory?.hosts.length ?? 0}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="vault-sidebar-space" />
        <div className="vault-section-label vault-connections-label">
          终端会话<span>{connections.length} 在线</span>
        </div>
        <div className="vault-connections">
          {[
            ...own,
            ...connections.filter(
              ({ tab }) => !own.some((item) => item.tab.id === tab.id),
            ),
          ].map(({ tab }) => (
            <button
              key={tab.id}
              className={workspace && active === tab.id ? 'selected' : ''}
              onClick={() => select(tab.id)}
            >
              <SquareTerminal size={14} />
              <span>{tab.title}</span>
              <i
                className={`state-dot ${statuses[tab.id]?.status === 'connected' ? 'online' : statuses[tab.id]?.status === 'connecting' ? 'connecting' : ''}`}
              />
            </button>
          ))}
          {!own.length && !connections.length && (
            <div className="empty-caption">没有活动连接</div>
          )}
        </div>
        <div className="vault-device-location" title={inventory?.appConfigPath}>
          <Layers3 size={12} />
          本机配置
        </div>
      </aside>
      <ResizeHandle
        value={preferences.vaultWidth}
        onChange={(vaultWidth) => preferences.set({ vaultWidth })}
        label="调整 Vault 侧栏宽度"
      />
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
          <div className="vault-session-toolbar">
            <span>
              <SquareTerminal size={13} />
              终端工作区
            </span>
            <button
              className="icon-button"
              aria-label="重命名当前终端"
              disabled={!selected}
              onClick={() => {
                setTerminalName(selected?.tab.title ?? '');
                setRenaming(true);
              }}
            >
              <Pencil size={13} />
            </button>
            <button
              className="icon-button"
              aria-label="新建当前主机终端"
              disabled={!desktop || !selected?.tab.hostId}
              onClick={() => {
                const host = inventory?.hosts.find(
                  (h) => h.id === selected?.tab.hostId,
                );
                if (host)
                  launch({ type: 'ssh', hostId: host.id }, host.name, host);
              }}
            >
              <Plus size={14} />
            </button>
            <Columns3 size={14} />
            <select
              aria-label="终端分屏布局"
              defaultValue=""
              onChange={(e) => {
                arrange(e.target.value as TerminalPreset);
                e.target.value = '';
              }}
              disabled={!active}
            >
              <option value="" disabled>
                分屏布局
              </option>
              <option value="single">单窗口</option>
              <option value="horizontal">左右</option>
              <option value="vertical">上下</option>
              <option value="columns">左中右</option>
              <option value="grid">上下左右 · 四宫格</option>
            </select>
          </div>
          <div className="vault-session-body">
            <div className="vault-terminal-dock">
              {tree && (
                <DockLayout
                  scope={SCOPE}
                  tree={tree}
                  describe={describe}
                  visible={visible && workspace}
                  onPanelFocus={(panel) => focus(panel.slice(9))}
                  onClose={(panel) => {
                    const found = all.find(
                      ({ tab }) => `terminal:${tab.id}` === panel,
                    );
                    if (found) close(found.owner, found.tab);
                  }}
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
          </div>
        </div>
      </main>
      <Modal
        title="重命名终端"
        description=""
        open={renaming}
        onClose={() => setRenaming(false)}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (selected)
              store.updateTab(selected.owner, selected.tab.id, {
                title: terminalName.trim(),
              });
            setRenaming(false);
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
