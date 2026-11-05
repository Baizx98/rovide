export function formatElapsed(
  seconds: number,
  format: 'units' | 'clock' = 'units',
  showSeconds = true,
) {
  const s = Math.max(0, Math.floor(seconds));
  if (format === 'clock') {
    const h = Math.floor(s / 3600),
      m = Math.floor((s % 3600) / 60);
    return [h, m, ...(showSeconds ? [s % 60] : [])]
      .map((n) => String(n).padStart(2, '0'))
      .join(':');
  }
  const units = [
    ['y', 365 * 86400],
    ['m', 30 * 86400],
    ['d', 86400],
    ['h', 3600],
    ['min', 60],
    ...(showSeconds ? [['s', 1]] : []),
  ] as [string, number][];
  let left = s;
  const parts: string[] = [];
  for (const [unit, size] of units) {
    const n = Math.floor(left / size);
    left %= size;
    if (n) parts.push(n + unit);
  }
  return parts.join(' ') || (showSeconds ? '0s' : '0min');
}
export function snippetFields(description: string, script: string) {
  if (!script.trim()) return null;
  const label = description.trim() || script.trim().split(/\r?\n/)[0];
  return { name: label, description: label, command: script };
}
