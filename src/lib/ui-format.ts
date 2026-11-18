export function formatElapsed(
  seconds: number,
  format: 'units' | 'clock' = 'units',
  showSeconds = true,
) {
  const s = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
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
export const durationStyles = [
  'units-seconds',
  'units-minutes',
  'clock-seconds',
  'clock-minutes',
  'days-clock',
  'compact',
  'verbose',
  'total-minutes',
  'total-seconds',
] as const;
export type DurationStyle = (typeof durationStyles)[number];
export function resolveDurationStyle(
  value: unknown,
  legacyFormat = 'units',
  legacySeconds = true,
): DurationStyle {
  return durationStyles.includes(value as DurationStyle)
    ? (value as DurationStyle)
    : legacyFormat === 'clock'
      ? legacySeconds
        ? 'clock-seconds'
        : 'clock-minutes'
      : legacySeconds
        ? 'units-seconds'
        : 'units-minutes';
}
export function formatDuration(
  seconds: number,
  style: DurationStyle,
  language = 'en',
) {
  const s = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  if (style === 'clock-seconds') return formatElapsed(s, 'clock', true);
  if (style === 'clock-minutes') return formatElapsed(s, 'clock', false);
  if (style === 'units-minutes') return formatElapsed(s, 'units', false);
  if (style === 'days-clock')
    return (
      Math.floor(s / 86400) + 'd ' + formatElapsed(s % 86400, 'clock', true)
    );
  if (style === 'total-minutes')
    return Math.floor(s / 60).toLocaleString(language) + 'min';
  if (style === 'total-seconds') return s.toLocaleString(language) + 's';
  if (style === 'compact')
    return formatElapsed(s).split(' ').slice(0, 2).join(' ');
  if (style === 'verbose') {
    const units = [
      ['day', 86400],
      ['hour', 3600],
      ['minute', 60],
      ['second', 1],
    ] as const;
    let remaining = s;
    const parts = units.flatMap(([unit, size]) => {
      const value = Math.floor(remaining / size);
      remaining %= size;
      return value
        ? [
            new Intl.NumberFormat(language, {
              style: 'unit',
              unit,
              unitDisplay: 'long',
            }).format(value),
          ]
        : [];
    });
    return (
      parts.join(' ') ||
      new Intl.NumberFormat(language, {
        style: 'unit',
        unit: 'second',
        unitDisplay: 'long',
      }).format(0)
    );
  }
  return formatElapsed(s);
}
export function snippetFields(description: string, script: string) {
  if (!script.trim()) return null;
  const label = description.trim() || script.trim().split(/\r?\n/)[0];
  return { name: label, description: label, command: script };
}
