import type { SftpEntry } from './backend';
const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});
export type SftpSort =
  'name' | 'size' | 'permissions' | 'owner' | 'group' | 'modified';
export function permissions(mode: number) {
  const chars = ['r', 'w', 'x'];
  let out = '';
  for (let i = 8; i >= 0; i--)
    out += mode & (1 << i) ? chars[(8 - i) % 3] : '-';
  if (mode & 0o4000)
    out = out.slice(0, 2) + (out[2] === 'x' ? 's' : 'S') + out.slice(3);
  if (mode & 0o2000)
    out = out.slice(0, 5) + (out[5] === 'x' ? 's' : 'S') + out.slice(6);
  if (mode & 0o1000) out = out.slice(0, 8) + (out[8] === 'x' ? 't' : 'T');
  return out;
}
export function fileSize(bytes: number) {
  if (bytes < 1024) return bytes + ' B';
  const unit = Math.min(3, Math.floor(Math.log(bytes) / Math.log(1024)));
  return (
    (bytes / 1024 ** unit).toFixed(unit === 1 ? 0 : 1) +
    ' ' +
    ['B', 'KiB', 'MiB', 'GiB'][unit]
  );
}
export function sortedEntries(
  entries: SftpEntry[],
  sort: SftpSort,
  descending: boolean,
  hidden: boolean,
  directoriesFirst: boolean,
) {
  return entries
    .filter((e) => hidden || !e.name.startsWith('.'))
    .sort((a, b) => {
      const dirs = directoriesFirst
        ? Number(b.directory) - Number(a.directory)
        : 0;
      if (dirs) return dirs;
      const av = a[sort],
        bv = b[sort];
      const result =
        typeof av === 'number' && typeof bv === 'number'
          ? av - bv
          : collator.compare(String(av ?? ''), String(bv ?? ''));
      return (
        (result || collator.compare(a.name, b.name)) * (descending ? -1 : 1)
      );
    });
}
export function parentPath(path: string) {
  return path.replace(/\/[^/]+\/?$/, '') || '/';
}
export function remoteJoin(dir: string, name: string) {
  return dir.replace(/\/$/, '') + '/' + name;
}
export const directoryCache = new Map<
  string,
  { value: import('./backend').SftpResult; at: number }
>();
export function cacheDirectory(
  host: string,
  path: string,
  value: import('./backend').SftpResult,
) {
  const key = JSON.stringify([host, path]);
  directoryCache.delete(key);
  directoryCache.set(key, { value, at: Date.now() });
  if (directoryCache.size > 30)
    directoryCache.delete(directoryCache.keys().next().value!);
}
export function invalidateDirectoryHost(host: string) {
  for (const key of directoryCache.keys())
    if (JSON.parse(key)[0] === host) directoryCache.delete(key);
}
