import { invoke, isTauri } from '@tauri-apps/api/core';

export interface AppInfo {
  name: string;
  version: string;
  platform: string;
}
export async function getAppInfo(): Promise<AppInfo> {
  if (!isTauri())
    return { name: 'Rovide', version: '0.1.0', platform: 'browser-preview' };
  return invoke<AppInfo>('app_info');
}
