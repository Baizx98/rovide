import { it, expect } from 'vitest';
import {
  parseEndpoint,
  endpointLabel,
  matchesHost,
  workspaceKey,
} from './quick-connect';
const host = {
  name: 'Tokyo',
  group: 'Lab',
  tags: ['k8s'],
  username: 'dev',
  target: 'srv.lan',
  port: 2244,
};
it('prefills OpenSSH addresses, including non-standard ports and IPv6', () => {
  expect(parseEndpoint(' ssh://dev@srv.lan:2244 ')).toEqual({
    username: 'dev',
    target: 'srv.lan',
    port: 2244,
  });
  expect(endpointLabel(parseEndpoint('me@[2001:db8::1]:100')!)).toBe(
    'me@[2001:db8::1]:100',
  );
  expect(parseEndpoint('me@srv')?.port).toBe(22);
});
it('rejects commands, passwords, options and invalid ports', () => {
  for (const value of [
    'ssh user@host',
    '-v@host',
    'x@-host',
    'dev:password@host',
    'x@host;exit',
    'x@host:0',
    'x@host:66000',
    'user@[:::]',
    'x@host/a',
  ])
    expect(parseEndpoint(value)).toBeUndefined();
});
it('searches several fields but only connects an exact endpoint', () => {
  expect(matchesHost(host, 'K8S  tok lab')).toBe(true);
  expect(matchesHost(host, 'dev@srv.lan:2244')).toBe(true);
  expect(matchesHost(host, 'dev@srv.lan')).toBe(false);
  expect(matchesHost(host, 'dev@srv')).toBe(false);
});
it('recognizes workspace chords on virtual keyboards and non-Latin layouts', () => {
  expect(workspaceKey({ key: 'P', code: '' })).toBe('KeyP');
  expect(workspaceKey({ key: 'k', code: 'Unidentified' })).toBe('KeyK');
  expect(workspaceKey({ key: 'PageUp', code: '' })).toBe('PageUp');
  expect(workspaceKey({ key: 'Д', code: 'KeyL' })).toBe('KeyL');
});
