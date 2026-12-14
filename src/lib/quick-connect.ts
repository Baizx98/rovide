// Windows virtual keyboards and remote sessions can send a key with no scan code.
export function workspaceKey(event: Pick<KeyboardEvent, 'key' | 'code'>) {
  if (/^[a-z]$/i.test(event.key)) return 'Key' + event.key.toUpperCase();
  if (event.key === 'PageUp' || event.key === 'PageDown') return event.key;
  return event.code;
}

export type Endpoint = { username: string; target: string; port: number };

// Parse an address only. Never pass arbitrary text from the launcher to a shell.
export function parseEndpoint(text: string): Endpoint | undefined {
  const input = text.trim().replace(/^ssh:\/\//i, '');
  const match =
    /^([a-zA-Z0-9_][\w.-]*)@(\[[a-fA-F0-9:.]+\]|[a-zA-Z0-9_][\w.-]*)(?::(\d{1,5}))?$/.exec(
      input,
    );
  if (!match) return;
  const [, username, label, rawPort] = match;
  const port = Number(rawPort ?? 22);
  if (!port || port > 65535 || label.includes('..')) return;
  if (label.startsWith('[')) {
    try {
      new URL('http://' + label);
    } catch {
      return;
    }
  }
  return { username, target: label.replace(/^\[|\]$/g, ''), port };
}

type Address = {
  username?: string | null;
  target: string;
  port?: number | null;
};
export function endpointLabel(host: Address) {
  const target =
    host.target.includes(':') && !host.target.startsWith('[')
      ? '[' + host.target + ']'
      : host.target;
  return (
    (host.username ? host.username + '@' : '') +
    target +
    (host.port && host.port !== 22 ? ':' + host.port : '')
  );
}

export function matchesHost(
  host: Address & { name: string; group: string; tags?: string[] },
  query: string,
) {
  const endpoint = parseEndpoint(query);
  if (endpoint)
    return (
      host.username === endpoint.username &&
      host.target.toLowerCase() === endpoint.target.toLowerCase() &&
      (host.port ?? 22) === endpoint.port
    );
  const terms = [
    host.name,
    endpointLabel(host),
    host.port ?? 22,
    host.group,
    ...(host.tags ?? []),
  ]
    .join(' ')
    .toLowerCase();
  return query
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .every((part) => terms.includes(part));
}
