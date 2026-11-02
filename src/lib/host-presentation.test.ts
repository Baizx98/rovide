import { it, expect } from 'vitest';
import { hostKind, hostSummary } from '../components/HostIdentity';
import type { Host } from './backend';
const host: Host = {
  id: 'a',
  name: 'Ubuntu',
  target: '10.0.0.1',
  username: 'dev',
  port: 22,
  identityFile: null,
  group: '',
  source: 'system',
};
it('uses the same user address and storage summary without duplicating the host name', () => {
  expect(hostSummary(host)).toBe('dev · 10.0.0.1 · SSH Config');
  expect(hostSummary({ ...host, port: 2222, source: 'app' })).toBe(
    'dev · 10.0.0.1:2222 · Rovide',
  );
});
it('selects icons from known hints and uses a generic icon for unknown systems', () => {
  expect(hostKind(host)).toBe('linux');
  expect(hostKind({ ...host, name: 'Windows' })).toBe('windows');
  expect(hostKind({ ...host, name: 'Docker' })).toBe('container');
  expect(hostKind({ ...host, name: 'Host' })).toBe('server');
});
