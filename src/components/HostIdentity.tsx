import { useVaultData } from '../lib/ui-store';
import { useEffect, useState, type CSSProperties } from 'react';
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
  const detected = useVaultData((s) =>
    host ? s.hostSystems?.[host.id] : undefined,
  );
  if (
    !local &&
    detected &&
    ['ubuntu', 'debian', 'fedora', 'arch'].includes(detected)
  )
    return <DistroLogo os={detected} size={size} />;
  const Icon = local
    ? Monitor
    : detected
      ? Terminal
      : {
          container: Container,
          windows: Monitor,
          mac: Apple,
          linux: Terminal,
          cloud: Cloud,
          server: Server,
        }[hostKind(host)];
  const color = local
    ? '#4b89b8'
    : {
        container: '#2496ed',
        windows: '#0078d4',
        mac: '#6d7685',
        linux: '#c49229',
        cloud: '#5d8cd6',
        server: '#4c83b5',
      }[hostKind(host)];
  return (
    <Icon
      className="host-system-icon"
      style={{ color }}
      size={size}
      strokeWidth={1.6}
      aria-hidden="true"
    />
  );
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
    if (host?.id && desktop) {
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

function DistroLogo({ os, size }: { os: string; size: number }) {
  return (
    <svg
      className="distro-logo"
      style={
        {
          color: (
            {
              ubuntu: '#e95420',
              debian: '#d70a53',
              fedora: '#3c6eb4',
              arch: '#1793d1',
            } as Record<string, string>
          )[os],
          '--host-icon-color': (
            {
              ubuntu: '#e95420',
              debian: '#d70a53',
              fedora: '#3c6eb4',
              arch: '#1793d1',
            } as Record<string, string>
          )[os],
        } as CSSProperties
      }
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      role="img"
      aria-label={os}
    >
      <title>{os}</title>
      {os === 'ubuntu' ? (
        <>
          <circle
            cx="16"
            cy="16"
            r="8.5"
            strokeDasharray="12.6 5.2"
            transform="rotate(-72.5 16 16)"
          />
          <circle cx="16" cy="4.5" r="2.4" fill="currentColor" stroke="none" />
          <circle cx="6" cy="21.8" r="2.4" fill="currentColor" stroke="none" />
          <circle cx="26" cy="21.8" r="2.4" fill="currentColor" stroke="none" />
        </>
      ) : os === 'debian' ? (
        <path
          d="M18 29C9 25 6 20 7 13 8 5 18 2 24 8c6 7-1 16-8 13-5-2-4-8 0-10 4-2 8 2 6 5-1 2-4 2-5 0"
          strokeLinecap="round"
        />
      ) : os === 'fedora' ? (
        <>
          <path d="M5 27V15a12 12 0 1 1 12 12Z" />
          <path
            d="M11 19h10m-7 7V12c0-5 8-5 8 0"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        </>
      ) : (
        <path d="m16 3 12 26-8-5-2-7h-4l-2 7-8 5Z" />
      )}
    </svg>
  );
}
