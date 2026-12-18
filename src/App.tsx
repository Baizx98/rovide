import { useCallback, useEffect, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Activity, PanelLeft, Settings2 } from 'lucide-react';
import {
  AppMenu,
  SettingsDialog,
  StatusBar,
  WindowControls,
} from './components/Chrome';
import { Vault } from './components/Vault';
import {
  backend,
  desktop,
  type Host,
  type HostInventory,
  type TerminalRequest,
} from './lib/backend';
import { t } from './lib/i18n';
import { useAppStore } from './lib/store';
import { queueTerminal } from './lib/terminal-runtime';
import { VAULT_TERMINALS } from './lib/terminal-surface';
import { resolveInterfaceStyle } from './lib/ui-appearance';
import { usePreferences } from './lib/ui-store';
import '@xterm/xterm/css/xterm.css';

export default function App() {
  const [monitor, setMonitor] = useState(false);
  const [vaultTopbar, setVaultTopbar] = useState<HTMLDivElement | null>(null);
  const { language, interfaceStyle, vaultCollapsed, set } = usePreferences();
  const [settings, setSettings] = useState<'theme' | 'sync' | 'status'>();
  const [inventory, setInventory] = useState<HostInventory>();
  const [hostError, setHostError] = useState('');

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  useEffect(() => {
    document.documentElement.dataset.uiStyle =
      resolveInterfaceStyle(interfaceStyle);
  }, [interfaceStyle]);
  useEffect(() => {
    if (!desktop) return;
    const drag = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (
        event.button !== 0 ||
        !target.closest('.application-bar') ||
        target.closest(
          'button,input,select,textarea,[role="tab"],[role="separator"],[role="dialog"]',
        )
      )
        return;
      event.preventDefault();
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
    } catch (error) {
      setHostError(String(error));
    }
  }, []);
  useEffect(() => {
    const synced = () => {
      void refresh();
    };
    window.addEventListener('rovide:vault-synced', synced);
    void refresh();
    return () => window.removeEventListener('rovide:vault-synced', synced);
  }, [refresh]);

  const newTerminal = () =>
    window.dispatchEvent(new Event('rovide:new-terminal'));
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (
        (!event.ctrlKey && !event.metaKey) ||
        event.isComposing ||
        document.querySelector('[role="dialog"]')
      )
        return;
      if (event.key === ',') {
        event.preventDefault();
        setSettings('theme');
      }
      if (event.key === '`' && !event.repeat) {
        event.preventDefault();
        newTerminal();
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);

  const launch = (request: TerminalRequest, title: string, host?: Host) => {
    const id = useAppStore.getState().openTab(VAULT_TERMINALS, 'terminal', {
      surface: 'vault',
      title,
      persistentSession:
        request.type === 'ssh' ? request.persistentSession : undefined,
      hostId: request.type === 'ssh' ? request.hostId : host?.id,
      environmentKind:
        request.type === 'local' ||
        request.type === 'wsl' ||
        request.type === 'ssh'
          ? request.type
          : undefined,
      directory: 'directory' in request ? request.directory : undefined,
      distribution: request.type === 'wsl' ? request.distribution : undefined,
    });
    queueTerminal(id, request);
    return id;
  };

  return (
    <div
      className="rovide-app vault"
      onContextMenu={(event) => event.preventDefault()}
    >
      <header className="application-bar">
        <AppMenu
          onTerminal={newTerminal}
          onSettings={() => setSettings('theme')}
        />
        <div className="vault-header-nav">
          <button
            title={t('切换侧边栏')}
            aria-label={t('切换侧边栏')}
            aria-expanded={!vaultCollapsed}
            onClick={() => set({ vaultCollapsed: !vaultCollapsed })}
          >
            <PanelLeft size={16} aria-hidden="true" />
            <span>Rovide</span>
          </button>
        </div>
        <div className="vault-topbar-slot" ref={setVaultTopbar} />
        <div className="application-actions">
          <button
            className="settings-button"
            aria-label="主机监控"
            title="主机监控"
            aria-pressed={monitor}
            onClick={() => setMonitor(!monitor)}
          >
            <Activity size={17} />
          </button>
          <button
            className="settings-button"
            aria-label={t('打开设置')}
            onClick={() => setSettings('theme')}
          >
            <Settings2 size={15} />
          </button>
        </div>
        <WindowControls />
      </header>
      <div className="application-pages">
        <Vault
          topbar={vaultTopbar}
          onSync={() => setSettings('sync')}
          inventory={inventory}
          error={hostError}
          refresh={refresh}
          onLaunch={launch}
        />
      </div>
      <StatusBar
        monitor={monitor}
        setMonitor={setMonitor}
        inventory={inventory}
        onSettings={() => setSettings('status')}
      />
      <SettingsDialog
        key={settings}
        initialSection={settings}
        open={!!settings}
        onClose={() => setSettings(undefined)}
        inventory={inventory}
      />
    </div>
  );
}
