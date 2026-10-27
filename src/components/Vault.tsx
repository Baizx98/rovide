import { useState } from 'react';
import {
  ChevronRight,
  Folder,
  KeyRound,
  Layers3,
  Server,
  SquareTerminal,
  X,
} from 'lucide-react';
import { HostManager } from './HostManager';
import { TerminalView } from './TerminalView';
import { Modal } from './Modal';
import { Button } from './ui/button';
import { useAppStore, GLOBAL, type WorkTab } from '../lib/store';
import { useDockStore } from '../lib/dock-store';
import { disposeTerminal, useTerminalStatus } from '../lib/terminal-runtime';
import type { Host, HostInventory, TerminalRequest } from '../lib/backend';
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
  const [section, setSection] = useState<'hosts' | 'keys'>('hosts');
  const [group, setGroup] = useState('');
  const [active, setActive] = useState<string | null>(null);
  const [closing, setClosing] = useState<{
    owner: string;
    tab: WorkTab;
  } | null>(null);
  const store = useAppStore();
  const statuses = useTerminalStatus((s) => s.sessions);
  const all = Object.entries(store.layouts).flatMap(([owner, l]) =>
    l.tabs.filter((t) => t.kind === 'terminal').map((tab) => ({ owner, tab })),
  );
  const own = all.filter(
    ({ owner, tab }) =>
      owner === GLOBAL &&
      tab.environmentKind !== 'local' &&
      tab.environmentKind !== 'wsl',
  );
  const selected = all.find(({ tab }) => tab.id === active);
  const tabs =
    selected && !own.some(({ tab }) => tab.id === selected.tab.id)
      ? [...own, selected]
      : own;
  const connections = all.filter(
    ({ tab }) =>
      statuses[tab.id]?.operation === 'ssh' &&
      ['connecting', 'connected'].includes(statuses[tab.id]?.status),
  );
  const groups = [
    ...new Set(inventory?.hosts.map((h) => h.group || '未分组') ?? []),
  ];
  const library = (next: 'hosts' | 'keys', nextGroup = '') => {
    setSection(next);
    setGroup(nextGroup);
    setActive(null);
  };
  const remove = (owner: string, tab: WorkTab) => {
    disposeTerminal(tab.id);
    store.closeTab(owner, tab.id);
    for (const scope of Object.keys(useDockStore.getState().layouts))
      useDockStore.getState().close(scope, `terminal:${tab.id}`);
    if (active === tab.id) setActive(null);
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
  return (
    <div className="vault-page" style={{ display: visible ? 'flex' : 'none' }}>
      <aside className="vault-sidebar">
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
          <button
            className={section === 'hosts' && !active ? 'selected' : ''}
            onClick={() => library('hosts')}
          >
            <Server size={16} />
            Hosts<span>{inventory?.hosts.length ?? 0}</span>
          </button>
          <button
            className={section === 'keys' && !active ? 'selected' : ''}
            onClick={() => library('keys')}
          >
            <KeyRound size={16} />
            Keychain
          </button>
        </nav>
        <div className="vault-section-label">分组</div>
        <div className="vault-groups">
          {groups.map((name) => (
            <button
              key={name}
              className={group === name && !active ? 'selected' : ''}
              onClick={() => library('hosts', name)}
            >
              <Folder size={14} />
              <span>{name}</span>
              <small>
                {
                  inventory?.hosts.filter((h) => (h.group || '未分组') === name)
                    .length
                }
              </small>
            </button>
          ))}
        </div>
        <div className="vault-section-label vault-connections-label">
          活动连接<span>{connections.length}</span>
        </div>
        <div className="vault-connections">
          {connections.map(({ tab }) => (
            <button
              key={tab.id}
              className={active === tab.id ? 'selected' : ''}
              onClick={() => setActive(tab.id)}
            >
              <SquareTerminal size={14} />
              <span>{tab.title}</span>
              <i
                className={`state-dot ${statuses[tab.id]?.status === 'connected' ? 'online' : 'connecting'}`}
              />
            </button>
          ))}
          {!connections.length && (
            <div className="empty-caption">没有活动连接</div>
          )}
        </div>
        <div className="vault-device-location" title={inventory?.appConfigPath}>
          <Layers3 size={12} />
          <span>本机配置</span>
          <ChevronRight size={11} />
        </div>
      </aside>
      <main className="vault-main">
        {tabs.length > 0 && (
          <div
            className="vault-session-tabs"
            role="tablist"
            aria-label="SSH 会话标签"
          >
            {tabs.map(({ owner, tab }) => (
              <div
                className={`vault-session-tab ${active === tab.id ? 'active' : ''}`}
                key={tab.id}
              >
                <button
                  role="tab"
                  aria-selected={active === tab.id}
                  onClick={() => setActive(tab.id)}
                >
                  <SquareTerminal size={13} />
                  <span>{tab.title}</span>
                  {statuses[tab.id]?.status === 'connected' && (
                    <i className="state-dot online" />
                  )}
                </button>
                <button
                  className="dock-close"
                  aria-label={`关闭 SSH 会话 ${tab.title}`}
                  onClick={() => close(owner, tab)}
                >
                  <X size={11} />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="vault-main-content">
          {!selected ? (
            <HostManager
              section={section}
              inventory={inventory}
              error={error}
              groupFilter={group}
              refresh={refresh}
              onLaunch={(request, title, host) =>
                setActive(onLaunch(request, title, host))
              }
            />
          ) : (
            <TerminalView
              tab={selected.tab}
              host={inventory?.hosts.find((h) => h.id === selected.tab.hostId)}
              visible={visible}
              onBind={(hostId) =>
                store.updateTab(selected.owner, selected.tab.id, { hostId })
              }
            />
          )}
        </div>
      </main>
      <Modal
        title="关闭 SSH 会话？"
        description="会话将断开，远端 tmux 会话仍会保留。"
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
