import { describe, it, expect } from 'vitest';
import {
  permissions,
  sortedEntries,
  cacheDirectory,
  directoryCache,
  invalidateDirectoryHost,
} from './sftp-files';
import type { SftpEntry } from './backend';
const entry = (name: string, size = 0, directory = false) =>
  ({
    name,
    path: '/' + name,
    size,
    directory,
    permissions: 0o100644,
    uid: 1,
    gid: 2,
    owner: 'user',
    group: 'group',
    modified: 1,
    fileType: directory ? 'directory' : 'file',
    symlink: false,
    linkTarget: null,
    targetDirectory: false,
  }) as SftpEntry;
describe('SFTP listing presentation', () => {
  it('formats Unix permissions, including special bits', () => {
    expect(permissions(0o100755)).toBe('rwxr-xr-x');
    expect(permissions(0o104755)).toBe('rwsr-xr-x');
    expect(permissions(0o041777)).toBe('rwxrwxrwt');
  });
  it('sorts metadata without mutating cached entries and keeps folders first', () => {
    const values = [
      entry('z', 2),
      entry('.hidden'),
      entry('folder', 0, true),
      entry('a', 12),
    ];
    expect(
      sortedEntries(values, 'size', true, false, true).map((e) => e.name),
    ).toEqual(['folder', 'a', 'z']);
    expect(values[0].name).toBe('z');
  });
  it('handles large directories as a flat list', () => {
    const values = Array.from({ length: 25000 }, (_, i) =>
      entry('file' + i, i),
    );
    expect(sortedEntries(values, 'size', true, true, false)[0].size).toBe(
      24999,
    );
  });
  it('isolates and bounds per-host directory caches', () => {
    directoryCache.clear();
    for (let i = 0; i < 40; i++)
      cacheDirectory('a', '/' + i, {
        path: '/' + i,
        entries: [],
        content: null,
        bytes: 0,
      });
    expect(directoryCache.size).toBe(30);
    cacheDirectory('b', '/1', {
      path: '/1',
      entries: [],
      content: null,
      bytes: 0,
    });
    invalidateDirectoryHost('a');
    expect(directoryCache.size).toBe(1);
    expect([...directoryCache.keys()][0]).toContain('b');
  });
});
