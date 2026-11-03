import { WebDavSettings } from './WebDavSettings';
import { terminalIds } from '../lib/terminal-surface';
import { useEffect, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {
  AlertCircle,
  Folder,
  Maximize2,
  Minus,
  PanelBottom,
  Server,
  Square,
  SquareTerminal,
  X,
} from 'lucide-react';
import { desktop, type HostInventory } from '../lib/backend';
import { useAppStore } from '../lib/store';
import { usePreferences } from '../lib/ui-store';
import { useOperations } from '../lib/operations';
import { useTerminalStatus } from '../lib/terminal-runtime';
import { Modal } from './Modal';
import { MonitorPopover } from './MonitorPopover';
import { Button } from './ui/button';
export function WindowControls() {
  const [maximized, setMaximized] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    if (!desktop) return;
    const win = getCurrentWindow();
    let dispose: (() => void) | undefined,
      cancelled = false;
    const update = () =>
      void win.isMaximized().then((v) => {
        if (!cancelled) {
          setMaximized(v);
          document.documentElement.classList.toggle('window-maximized', v);
        }
      });
    update();
    void win.onResized(update).then((unlisten) => {
      if (cancelled) unlisten();
      else dispose = unlisten;
    });
    return () => {
      cancelled = true;
      dispose?.();
    };
  }, []);
  const perform = (action: () => Promise<void>) => {
    if (desktop) void action().catch((e) => setError(String(e)));
  };
  return (
    <>
      <div className="window-controls">
        <button
          aria-label="最小化"
          disabled={!desktop}
          onClick={() => perform(() => getCurrentWindow().minimize())}
        >
          <Minus size={15} />
        </button>
        <button
          aria-label={maximized ? '还原窗口' : '最大化'}
          disabled={!desktop}
          onClick={() => perform(() => getCurrentWindow().toggleMaximize())}
        >
          {maximized ? <Square size={12} /> : <Maximize2 size={13} />}
        </button>
        <button
          className="window-close"
          aria-label="关闭应用"
          disabled={!desktop}
          onClick={() => perform(() => getCurrentWindow().close())}
        >
          <X size={16} />
        </button>
      </div>
      {desktop &&
        !maximized &&
        (
          [
            'North',
            'South',
            'East',
            'West',
            'NorthEast',
            'NorthWest',
            'SouthEast',
            'SouthWest',
          ] as const
        ).map((edge) => (
          <div
            key={edge}
            className={`window-resize-edge ${edge}`}
            onPointerDown={(e) => {
              e.preventDefault();
              perform(() => getCurrentWindow().startResizeDragging(edge));
            }}
          />
        ))}
      {error && (
        <div className="window-error" role="alert">
          {error}
        </div>
      )}
    </>
  );
}
export function AppMenu({
  onProject,
  onTerminal,
  onNavigate,
  onSettings,
  onReset,
  onToggleTerminal,
}: {
  onProject: () => void;
  onTerminal: () => void;
  onNavigate: (page: 'workbench' | 'vault') => void;
  onSettings: () => void;
  onReset: () => void;
  onToggleTerminal: () => void;
}) {
  const [open, setOpen] = useState(false),
    [category, setCategory] = useState('文件'),
    [about, setAbout] = useState(false);
  const execute = (fn: () => void) => {
    setOpen(false);
    fn();
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setOpen((v) => !v);
      }
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  const menus: Record<
    string,
    { label: string; key?: string; action: () => void }[]
  > = {
    文件: [
      { label: '添加项目…', action: onProject },
      { label: '设置…', key: 'Ctrl+,', action: onSettings },
      {
        label: '退出',
        action: () => {
          if (desktop) void getCurrentWindow().close();
        },
      },
    ],
    视图: [
      {
        label: 'Agent 工作台',
        key: 'Ctrl+1',
        action: () => onNavigate('workbench'),
      },
      { label: 'SSH Vault', key: 'Ctrl+2', action: () => onNavigate('vault') },
      { label: '底部终端', key: 'Ctrl+`', action: onToggleTerminal },
      { label: '恢复当前布局', action: onReset },
    ],
    终端: [{ label: '新建终端', action: onTerminal }],
    帮助: [{ label: '关于 Rovide', action: () => setAbout(true) }],
  };
  return (
    <div className="app-menu-anchor">
      <button
        className="application-brand"
        aria-label="Rovide 主菜单"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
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
      </button>
      {open && (
        <>
          <button
            className="menu-dismiss"
            aria-label="关闭主菜单"
            onClick={() => setOpen(false)}
          />
          <div className="traditional-menu">
            <nav>
              {Object.keys(menus).map((item) => (
                <button
                  key={item}
                  className={category === item ? 'active' : ''}
                  onClick={() => setCategory(item)}
                >
                  {item}
                </button>
              ))}
            </nav>
            {menus[category].map((item) => (
              <button key={item.label} onClick={() => execute(item.action)}>
                <span>{item.label}</span>
                <kbd>{item.key}</kbd>
              </button>
            ))}
          </div>
        </>
      )}
      <Modal
        title="Rovide"
        description="Remote-first · Agent-native workspace"
        open={about}
        onClose={() => setAbout(false)}
      >
        <p className="muted">v0.1.0 · Tauri 2 / React / Rust</p>
      </Modal>
    </div>
  );
}
export function SettingsDialog({
  open,
  onClose,
  inventory,
  onTerminalSpan,
}: {
  open: boolean;
  onClose: () => void;
  inventory?: HostInventory;
  onTerminalSpan: (wide: boolean) => void;
}) {
  const prefs = usePreferences();
  return (
    <Modal
      title="设置"
      description="外观、布局与本机运行记录"
      open={open}
      onClose={onClose}
    >
      <label className="form-field">
        终端配色
        <select
          aria-label="终端配色"
          value={prefs.terminalTheme}
          onChange={(e) =>
            prefs.set({
              terminalTheme: e.target.value as 'auto' | 'light' | 'dark',
            })
          }
        >
          <option value="auto">跟随应用主题</option>
          <option value="light">浅色</option>
          <option value="dark">深色</option>
        </select>
      </label>
      <label className="form-field">
        终端字号
        <select
          value={prefs.fontSize}
          onChange={(e) => prefs.set({ fontSize: Number(e.target.value) })}
        >
          {[11, 12, 13, 14, 15, 16, 18, 20].map((size) => (
            <option key={size}>{size}</option>
          ))}
        </select>
      </label>
      <label className="form-field">
        工作台底部终端宽度
        <select
          value={prefs.terminalWide ? 'wide' : 'chat'}
          onChange={(e) => onTerminalSpan(e.target.value === 'wide')}
        >
          <option value="wide">聊天 + 文件区</option>
          <option value="chat">仅聊天区</option>
        </select>
      </label>
      <label className="checkbox-field">
        <input
          type="checkbox"
          checked={prefs.logsEnabled}
          onChange={(e) => prefs.set({ logsEnabled: e.target.checked })}
        />
        记录连接与 SFTP 事件
      </label>
      <p className="form-note">
        Logs 记录状态和传输结果，不记录终端输出或密钥内容。
      </p>
      <label className="form-field">
        主机展示
        <select
          value={prefs.hostView}
          onChange={(e) =>
            prefs.set({ hostView: e.target.value as 'grid' | 'list' })
          }
        >
          <option value="grid">Grid</option>
          <option value="list">List</option>
        </select>
      </label>
      {open && <WebDavSettings />}
      <div className="settings-config-path">
        <Folder size={14} />
        <span>{inventory?.appConfigPath ?? '本机配置（桌面应用）'}</span>
      </div>
      <div className="dialog-actions">
        <Button
          variant="outline"
          onClick={() =>
            prefs.set({ sidebarWidth: 246, vaultWidth: 220, sftpWidth: 300 })
          }
        >
          重置侧栏宽度
        </Button>
        <Button onClick={onClose}>完成</Button>
      </div>
    </Modal>
  );
}
export function StatusBar({
  page,
  inventory,
  onTerminalSpan,
}: {
  page: 'workbench' | 'vault';
  inventory?: HostInventory;
  onTerminalSpan: (wide: boolean) => void;
}) {
  const store = useAppStore(),
    allStatuses = useTerminalStatus((s) => s.sessions),
    prefs = usePreferences(),
    operations = useOperations();
  const allowed = terminalIds(
    store.layouts,
    page === 'vault' ? 'vault' : 'workbench',
  );
  const statuses = Object.fromEntries(
    Object.entries(allStatuses).filter(([id]) => allowed.has(id)),
  );
  const project = store.workspaces.find((p) => p.id === store.activeId),
    live = Object.values(statuses).filter((s) =>
      ['connected', 'running', 'connecting'].includes(s.status),
    );
  const connected = new Set(
    live
      .filter((s) => s.operation === 'ssh' && s.status === 'connected')
      .map((s) => s.hostId),
  ).size;
  const host = inventory?.hosts.find(
    (h) =>
      h.id === (page === 'vault' ? operations.vaultHostId : project?.hostId),
  );
  const errors = Object.values(statuses).filter((s) => s.status === 'error'),
    [details, setDetails] = useState(false);
  const [panel, setPanel] = useState<
    'sessions' | 'connection' | 'agent' | 'sftp' | 'monitor' | null
  >(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const terminals = Object.values(store.layouts)
    .flatMap((l) => l.tabs)
    .filter((t) => t.kind === 'terminal' && allowed.has(t.id));
  const active =
    page === 'vault' && operations.vaultTerminalId
      ? statuses[operations.vaultTerminalId]
      : undefined;
  const elapsed =
    active?.startedAt &&
    ['connected', 'connecting', 'running'].includes(active.status)
      ? Math.max(0, Math.floor((now - active.startedAt) / 1000))
      : undefined;
  const stateNames: Record<string, string> = {
    connected: '已连接',
    connecting: '连接中',
    running: '运行中',
    closed: '已断开',
    error: '异常',
    idle: '未连接',
  };
  return (
    <footer className="status-bar">
      <button
        className="status-project"
        title="查看当前项目或连接详情"
        onClick={() => setPanel('connection')}
      >
        <Folder size={11} />
        {page === 'vault'
          ? operations.vaultActive
            ? (host?.name ?? '终端工作区')
            : 'SSH Vault'
          : (project?.name ?? '未选择项目')}
      </button>
      {page === 'vault' && operations.vaultActive && active?.cwd && (
        <button
          className="status-cwd"
          title={active.cwd}
          onClick={() => setPanel('connection')}
        >
          {active.cwd}
        </button>
      )}
      <div className="status-spacer" />
      <button title="查看主机资源监视器" onClick={() => setPanel('monitor')}>
        <Server size={12} />
        监视器{host ? ' · ' + host.name : ''}
      </button>
      <button title="查看连接与终端列表" onClick={() => setPanel('sessions')}>
        <Server size={11} />
        {connected} 台
        <SquareTerminal size={11} />
        {live.length} 个终端
      </button>
      {page === 'vault' && elapsed !== undefined && (
        <button
          title="当前终端运行时长（含连接等待）；不是 Agent 任务耗时"
          onClick={() => setPanel('connection')}
        >
          终端 {Math.floor(elapsed / 60)}:
          {String(elapsed % 60).padStart(2, '0')}
        </button>
      )}
      <button
        title="查看 Agent 额度与任务状态"
        onClick={() => setPanel('agent')}
      >
        Agent 未连接
      </button>
      <button
        title="查看文件传输状态"
        onClick={() => setPanel('sftp')}
        className={operations.sftpPending ? 'status-busy' : ''}
      >
        SFTP{' '}
        {operations.sftpPending ? `${operations.sftpPending} 处理中` : '空闲'}
      </button>
      {page === 'workbench' && (
        <button
          title="切换工作台终端宽度"
          onClick={() => onTerminalSpan(!prefs.terminalWide)}
        >
          <PanelBottom size={12} />
          {prefs.terminalWide ? '全宽终端' : '聊天区终端'}
        </button>
      )}
      {!!errors.length && (
        <button
          className="status-error"
          title="查看终端错误"
          onClick={() => setDetails(true)}
        >
          <AlertCircle size={11} />
          {errors.length}
        </button>
      )}
      <Modal
        title={
          panel === 'monitor'
            ? '主机监视器'
            : panel === 'sessions'
              ? '终端会话'
              : panel === 'agent'
                ? 'Agent 状态'
                : panel === 'sftp'
                  ? 'SFTP 操作'
                  : '当前上下文'
        }
        description=""
        open={!!panel}
        placement="bottom"
        onClose={() => setPanel(null)}
      >
        {panel === 'monitor' && (
          <MonitorPopover
            hostId={page === 'vault' ? operations.vaultHostId : project?.hostId}
          />
        )}
        {panel === 'sessions' && (
          <div className="status-session-list">
            {terminals.map((t) => (
              <button
                className={
                  t.id === operations.vaultTerminalId ? 'selected' : ''
                }
                key={t.id}
                onClick={() => {
                  if (page === 'vault') location.hash = 'vault';
                  window.dispatchEvent(
                    new CustomEvent(
                      page === 'vault'
                        ? 'rovide:terminal-select'
                        : 'rovide:workbench-terminal-select',
                      { detail: t.id },
                    ),
                  );
                  setPanel(null);
                }}
              >
                <SquareTerminal size={16} />
                <span>
                  <strong>{t.title}</strong>
                  <small>
                    {inventory?.hosts.find((h) => h.id === t.hostId)?.target ??
                      t.hostId}
                  </small>
                </span>
                <small>{stateNames[statuses[t.id]?.status] ?? '未连接'}</small>
              </button>
            ))}
            {!terminals.length && <p className="muted">尚未创建 SSH 终端</p>}
          </div>
        )}
        {panel === 'agent' && (
          <div className="status-detail">
            <p>Provider：尚未接入</p>
            <p>使用额度：暂无可读取的 Provider 数据</p>
            <p>任务：未运行</p>
            <p className="muted">
              接入原生 Agent
              协议后显示真实额度及任务开始、完成时间。终端时长单独统计。
            </p>
          </div>
        )}
        {panel === 'sftp' && (
          <div className="status-detail">
            <p>
              {operations.sftpPending
                ? `${operations.sftpPending} 个文件操作进行中`
                : '当前没有进行中的文件操作'}
            </p>
            <p className="muted">
              文件操作按需使用独立的 SFTP
              通道；空闲不代表终端已断开。操作结果可在 Logs 中查看。
            </p>
          </div>
        )}
        {panel === 'connection' && (
          <div className="status-detail">
            {page === 'vault' && !operations.vaultActive ? (
              <>
                <p>Vault：本机配置</p>
                <p>SSH Config：{inventory?.systemConfigPath ?? '—'}</p>
                <p>Rovide：{inventory?.appConfigPath ?? '—'}</p>
              </>
            ) : page === 'vault' ? (
              <>
                <p>连接：{host?.name ?? '未选择终端'}</p>
                <p>
                  目标：{host?.username ? `${host.username}@` : ''}
                  {host?.target ?? '—'}
                  {host?.port ? `:${host.port}` : ''}
                </p>
                <p>
                  来源：
                  {host?.source === 'system'
                    ? '本机 SSH Config'
                    : 'Rovide 配置'}
                </p>
                <p>跳板：{host?.proxyJump ?? '使用 SSH Config 或直连'}</p>
                <p>状态：{stateNames[active?.status ?? 'idle']}</p>
                <p>目录：{active?.cwd ?? 'Shell 尚未报告当前路径'}</p>
              </>
            ) : (
              <>
                <p>项目：{project?.name ?? '未选择'}</p>
                <p>目录：{project?.directory ?? '—'}</p>
                <p>环境：{project?.kind ?? '—'}</p>
              </>
            )}
          </div>
        )}
      </Modal>
      <Modal
        title="终端错误"
        placement="bottom"
        description=""
        open={details}
        onClose={() => setDetails(false)}
      >
        {errors.map((error, index) => (
          <div className="inline-error" key={index}>
            {error.message ?? '终端连接失败'}
          </div>
        ))}
      </Modal>
    </footer>
  );
}
