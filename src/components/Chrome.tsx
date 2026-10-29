import { useEffect, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {
  AlertCircle,
  ChevronDown,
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
        if (!cancelled) setMaximized(v);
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
        <span>rovide</span>
        <ChevronDown size={11} />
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
    statuses = useTerminalStatus((s) => s.sessions),
    prefs = usePreferences(),
    operations = useOperations();
  const project = store.workspaces.find((p) => p.id === store.activeId),
    live = Object.values(statuses).filter((s) =>
      ['connected', 'running', 'connecting'].includes(s.status),
    );
  const connected = new Set(
    live
      .filter((s) => s.operation === 'ssh' && s.status === 'connected')
      .map((s) => s.hostId),
  ).size;
  const host = inventory?.hosts.find((h) => h.id === operations.vaultHostId);
  const errors = Object.values(statuses).filter((s) => s.status === 'error'),
    [details, setDetails] = useState(false);
  return (
    <footer className="status-bar">
      <span className="status-project" title={project?.directory}>
        <Folder size={11} />
        {page === 'vault'
          ? operations.vaultActive
            ? (host?.name ?? '终端工作区')
            : 'SSH Vault'
          : (project?.name ?? '未选择项目')}
      </span>
      <span title="当前项目设备">
        {page === 'vault'
          ? operations.vaultActive
            ? (host?.target ?? '—')
            : '本机配置'
          : project?.kind === 'local'
            ? '本机'
            : project?.kind === 'wsl'
              ? project.distribution
              : (project?.host ?? '—')}
      </span>
      <div className="status-spacer" />
      <span title="已就绪的 SSH 终端主机">
        <Server size={11} />
        {connected}
      </span>
      <span title="运行或连接中的终端">
        <SquareTerminal size={11} />
        {live.length}
      </span>
      <span className={operations.sftpPending ? 'status-busy' : ''}>
        SFTP{' '}
        {operations.sftpPending ? `${operations.sftpPending} 处理中` : '空闲'}
      </span>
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
        title="终端错误"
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
