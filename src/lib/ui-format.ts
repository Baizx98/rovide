export function formatElapsed(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return s + 's';
  if (s < 3600)
    return Math.floor(s / 60) + 'min' + (s % 60 ? ' ' + (s % 60) + 's' : '');
  const m = Math.floor((s % 3600) / 60);
  return Math.floor(s / 3600) + 'h' + (m ? ' ' + m + 'min' : '');
}
export function snippetFields(description: string, script: string) {
  if (!script.trim()) return null;
  const label = description.trim() || script.trim().split(/\r?\n/)[0];
  return { name: label, description: label, command: script };
}
