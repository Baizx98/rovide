import { t } from '../lib/i18n';
import { SettingsPanel } from './SettingsPanel';
import { useEffect, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Maximize2, Minus, Square, X } from 'lucide-react';
import { desktop, type HostInventory } from '../lib/backend';
import { Modal } from './Modal';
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
          aria-label={t('最小化')}
          disabled={!desktop}
          onClick={() => perform(() => getCurrentWindow().minimize())}
        >
          <Minus size={15} />
        </button>
        <button
          aria-label={maximized ? t('还原窗口') : t('最大化')}
          disabled={!desktop}
          onClick={() => perform(() => getCurrentWindow().toggleMaximize())}
        >
          {maximized ? <Square size={12} /> : <Maximize2 size={13} />}
        </button>
        <button
          className="window-close"
          aria-label={t('关闭应用')}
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
      { label: t('添加项目…'), action: onProject },
      { label: t('设置…'), key: 'Ctrl+,', action: onSettings },
      {
        label: t('退出'),
        action: () => {
          if (desktop) void getCurrentWindow().close();
        },
      },
    ],
    视图: [
      {
        label: t('Agent 工作台'),
        key: 'Ctrl+1',
        action: () => onNavigate('workbench'),
      },
      { label: 'SSH Vault', key: 'Ctrl+2', action: () => onNavigate('vault') },
      { label: t('底部终端'), key: 'Ctrl+`', action: onToggleTerminal },
      { label: t('恢复当前布局'), action: onReset },
    ],
    终端: [{ label: t('新建终端'), action: onTerminal }],
    帮助: [{ label: t('关于 Rovide'), action: () => setAbout(true) }],
  };
  return (
    <div className="app-menu-anchor">
      <button
        className="application-brand"
        aria-label={t('Rovide 主菜单')}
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
            aria-label={t('关闭主菜单')}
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
                  {t(item)}
                </button>
              ))}
            </nav>
            {(menus[category] ?? menus.文件).map((item) => (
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
  return (
    <SettingsPanel
      open={open}
      onClose={onClose}
      inventory={inventory}
      onTerminalSpan={onTerminalSpan}
    />
  );
}

export { StatusBar } from './StatusBar';
