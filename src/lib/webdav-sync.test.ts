import { describe, expect, it } from 'vitest';
import { webdavDirectory } from './webdav-sync';

describe('fixed WebDAV directory', () => {
  it('appends the application directory once for each provider', () => {
    for (const url of [
      'https://dav.jianguoyun.com/dav',
      'https://dav.jianguoyun.com/dav/',
      'https://dav.jianguoyun.com/dav/rovide/',
    ]) {
      expect(webdavDirectory(url)).toBe(
        'https://dav.jianguoyun.com/dav/rovide/',
      );
    }
    expect(
      webdavDirectory('https://cloud.example/remote.php/dav/files/alice/'),
    ).toBe('https://cloud.example/remote.php/dav/files/alice/rovide/');
    expect(webdavDirectory('http://localhost:8080')).toBe(
      'http://localhost:8080/rovide/',
    );
  });
  it('rejects unsafe or ambiguous service addresses', () => {
    for (const url of [
      '',
      'file:///tmp/dav',
      'https://user:secret@example.com/',
      'https://example.com/dav?folder=x',
      'https://example.com/dav#x',
    ]) {
      expect(webdavDirectory(url)).toBe('');
    }
  });
});
