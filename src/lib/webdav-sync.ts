export interface WebdavSyncStatus {
  enabled: boolean;
  directory: string;
  busy: boolean;
  committing: boolean;
  phase: string;
  error: string | null;
  lastSync: number | null;
  hasPreview: boolean;
  requestId: string | null;
}
export interface SyncChange {
  id: string;
  kind: 'host' | 'key' | 'identity';
  name: string;
  action: 'upload' | 'download' | 'delete' | 'conflict';
  conflict: boolean;
  local: { name: string; detail: string } | null;
  cloud: { name: string; detail: string } | null;
  fields: string[];
}
export interface WebdavSyncPreview {
  id: string;
  changes: SyncChange[];
  conflicts: number;
  hosts: number;
  keys: number;
  identities: number;
  warnings: string[];
  cloudExists: boolean;
}
export type SyncChoice = 'local' | 'cloud';
export function webdavDirectory(value: string): string {
  try {
    const url = new URL(value.trim());
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      return '';
    let path = url.pathname.replace(/\/+$/, '');
    if (path.endsWith('/rovide')) path = path.slice(0, -7);
    url.pathname = path + '/rovide/';
    return url.href;
  } catch {
    return '';
  }
}
