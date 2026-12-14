// Treat OSC 7 as directory metadata only, including PowerShell drive URIs.
export function terminalDirectory(
  uri: string,
  windows = false,
): string | undefined {
  try {
    if (!uri.startsWith('file://')) return;
    const url = new URL(uri);
    const path = decodeURIComponent(url.pathname);
    if (windows) {
      if (
        url.hostname ||
        !/^\/[a-z]:\//i.test(path) ||
        /[\x00-\x1f\x7f]/.test(path)
      )
        return;
      return path.slice(1).replaceAll('/', '\\');
    }
    if (path.startsWith('/') && !/[\x00-\x1f\x7f]/.test(path)) return path;
  } catch {
    /* Ignore malformed terminal metadata. */
  }
}
export function rankedHosts<T extends { id: string; name: string }>(
  hosts: T[],
  usage: Record<string, { count: number; last: number }>,
): T[] {
  return [...hosts].sort(
    (a, b) =>
      (usage[b.id]?.count ?? 0) - (usage[a.id]?.count ?? 0) ||
      (usage[b.id]?.last ?? 0) - (usage[a.id]?.last ?? 0) ||
      a.name.localeCompare(b.name),
  );
}
