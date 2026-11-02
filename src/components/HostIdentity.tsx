import { useEffect, useState } from 'react';
import { backend, desktop, type ResolvedHost } from '../lib/backend';
import {
  Apple,
  Cloud,
  Container,
  Monitor,
  Server,
  Terminal,
} from 'lucide-react';
import type { Host } from '../lib/backend';
export function hostKind(host?: Host) {
  const hint = [host?.name, host?.target, ...(host?.tags ?? [])]
    .join(' ')
    .toLowerCase();
  if (/docker|container/.test(hint)) return 'container';
  if (/windows|win32|win11|win10/.test(hint)) return 'windows';
  if (/macos|darwin|macbook/.test(hint)) return 'mac';
  if (/ubuntu|debian|linux|centos|fedora|archlinux|wsl/.test(hint))
    return 'linux';
  if (/cloud|aws|azure|tencent|aliyun/.test(hint)) return 'cloud';
  return 'server';
}
export function HostIcon({
  host,
  size = 18,
  local = false,
}: {
  host?: Host;
  size?: number;
  local?: boolean;
}) {
  const Icon = local
    ? Monitor
    : {
        container: Container,
        windows: Monitor,
        mac: Apple,
        linux: Terminal,
        cloud: Cloud,
        server: Server,
      }[hostKind(host)];
  return <Icon size={size} strokeWidth={1.6} aria-hidden="true" />;
}
export function hostSummary(host?: Host) {
  if (!host) return 'Local · System shell';
  return [
    host.username || 'SSH user',
    host.target + (host.port && host.port !== 22 ? ':' + host.port : ''),
    host.source === 'system' ? 'SSH Config' : 'Rovide',
  ].join(' · ');
}
const resolutions = new WeakMap<Host, Promise<ResolvedHost>>();
export function HostSummary({ host }: { host?: Host }) {
  const [resolved, setResolved] = useState<{
    host: Host;
    config: ResolvedHost;
  }>();
  useEffect(() => {
    let active = true;
    if (host && desktop) {
      let request = resolutions.get(host);
      if (!request) {
        request = backend.resolveHost(host.id);
        resolutions.set(host, request);
      }
      void request
        .then((config) => {
          if (active) setResolved({ host, config });
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [host]);
  const config = resolved?.host === host ? resolved?.config : undefined;
  const text = hostSummary(
    host && config
      ? {
          ...host,
          username: config.username,
          target: config.hostname,
          port: Number(config.port) || host.port,
        }
      : host,
  );
  return (
    <small className="host-summary" title={text}>
      {text}
    </small>
  );
}
