import { t } from './lib/i18n';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { initializeStorage, flushStorage } from './lib/app-storage';
import './styles.css';
import './vault-visuals.css';
import './ui-appearance.css';
import './status-ui.css';
import './sync-ui.css';
import './terminal-launcher.css';
import './fleet.css';
async function start() {
  await initializeStorage();
  const { default: App } = await import('./App');
  const showError = () => {
    if (document.getElementById('storage-error')) return;
    const banner = document.createElement('button');
    banner.id = 'storage-error';
    banner.className = 'storage-error';
    banner.textContent = t('配置保存失败，点击重试');
    banner.onclick = () =>
      void flushStorage()
        .then(() => banner.remove())
        .catch(() => {});
    document.body.append(banner);
  };
  window.addEventListener('rovide:storage-error', showError);
  if (isTauri())
    await getCurrentWindow().onCloseRequested(async (e) => {
      e.preventDefault();
      if (
        !window.dispatchEvent(
          new Event('rovide:before-close', { cancelable: true }),
        )
      )
        return;
      try {
        await flushStorage();
        await getCurrentWindow().destroy();
      } catch {
        showError();
      }
    });
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}
void start().catch(() => {
  const root = document.getElementById('root')!;
  root.textContent = t(
    '无法读取 Rovide 配置。原文件未修改，请检查 ~/.rovide 的权限和配置文件。',
  );
});
