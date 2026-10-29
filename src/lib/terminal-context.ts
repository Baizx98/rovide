// OSC 7 is directory metadata from the remote shell, never a command to execute.
export function terminalDirectory(uri: string): string | undefined {
  try {
    if (!uri.startsWith('file://')) return;
    const path = decodeURIComponent(new URL(uri).pathname);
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
