import { useCallback, useEffect, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Server, Settings2 } from 'lucide-react';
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
  const [vaultTopbar, setVaultTopbar] = useState<HTMLDivElement | null>(null);
  const [vaultMenu, setVaultMenu] = useState<HTMLSpanElement | null>(null);
  const { language, interfaceStyle } = usePreferences();
  const [settings, setSettings] = useState(false);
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
      if (!event.ctrlKey && !event.metaKey) return;
      if (event.key === ',') {
        event.preventDefault();
        setSettings(true);
      }
      if (event.key === '`' && !event.repeat) {
        event.preventDefault();
        newTerminal();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  const launch = (request: TerminalRequest, title: string, host?: Host) => {
    const id = useAppStore.getState().openTab(VAULT_TERMINALS, 'terminal', {
      surface: 'vault',
      title,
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
          onSettings={() => setSettings(true)}
        />
        <div className="vault-header-nav">
          <button
            title={t('打开主机列表')}
            aria-label={t('打开主机列表')}
            onClick={() => window.dispatchEvent(new Event('rovide:vault-home'))}
          >
            <Server size={14} aria-hidden="true" />
            <span>SSH Vault</span>
          </button>
          <span className="vault-menu-slot" ref={setVaultMenu} />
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
        <Vault
          topbar={vaultTopbar}
          menuAnchor={vaultMenu}
          inventory={inventory}
          error={hostError}
          refresh={refresh}
          onLaunch={launch}
        />
      </div>
      <StatusBar inventory={inventory} />
      <SettingsDialog
        open={settings}
        onClose={() => setSettings(false)}
        inventory={inventory}
      />
    </div>
  );
}
