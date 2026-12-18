import type { Terminal } from '@xterm/xterm';
import { create } from 'zustand';
// Match only complete, already echoed, fixed commands. Never retain input streams,
// screen contents, command arguments or data from alternate-screen programs.
export const suggestions = [
  'pwd',
  'ls -la',
  'df -h',
  'nvidia-smi',
  'git status --short',
  'uptime',
  'who',
  'free -h',
  'top',
  'htop',
  'nvtop',
  'git status',
  'ls',
  'ls -l',
  'pnpm test',
  'pnpm build',
  'docker ps',
  'tmux ls',
  'uname -a',
  'nproc',
  'ps aux',
];
export const useRecall = create<{ recent: string[] }>(() => ({ recent: [] }));
export function knownCommand(line: string) {
  const command = line
    .match(/(?:^|[\s\w:~\/\\.\-])[$#>❯%]\s+([^\r\n]+)$/u)?.[1]
    ?.trim();
  return suggestions.find((x) => x === command);
}
export function rememberVisible(term: Terminal, text: string) {
  if (text !== '\r' || term.buffer.active.type !== 'normal') return;
  const b = term.buffer.active,
    line = b.getLine(b.baseY + b.cursorY);
  if (!line || line.isWrapped) return;
  const command = knownCommand(line.translateToString(true));
  if (command)
    useRecall.setState(({ recent }) => ({
      recent: [command, ...recent.filter((x) => x !== command)],
    }));
}
