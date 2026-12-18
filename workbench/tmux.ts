export type Mux = {
  id: string;
  created: number;
  clients: number;
  name: string;
  program: string;
  cwd: string;
};
export const validName = (v: string) =>
  /^[a-zA-Z0-9_][a-zA-Z0-9_-]{0,47}$/.test(v);
export function parseList(raw: string) {
  const lines = raw.split(/\r?\n/);
  const i = lines.findIndex((x) => x.startsWith('RV_'));
  const error: Record<string, string> = {
    RV_NO_TMUX: '未安装 tmux，请先使用普通 SSH 安装 tmux',
    RV_GONE: '会话已结束，请刷新列表',
    RV_RENAME: '重命名失败，请检查名称是否重复',
    RV_UNAVAILABLE: '无法读取 tmux 套接字',
  };
  for (const line of lines) if (error[line]) throw Error(error[line]);
  if (!lines[i]?.startsWith('RV_TMUX ')) throw Error('无法读取 tmux 列表');
  const items: Mux[] = [];
  for (const line of lines.slice(i + 1)) {
    if (!line) continue;
    const [id, created, clients, name, program, ...cwd] = line.split('\t');
    if (
      !/^\$\d+$/.test(id) ||
      !/^\d+$/.test(created) ||
      !/^\d+$/.test(clients) ||
      !name ||
      !cwd.length
    )
      continue;
    items.push({
      id: id.slice(1),
      created: +created,
      clients: +clients,
      name,
      program,
      cwd: cwd.join('\t'),
    });
  }
  return { version: lines[i].slice(8), items };
}
export function address(input: string) {
  const m = input
    .trim()
    .match(
      /^(?:ssh\s+)?(?:-p\s+(\d+)\s+)?(?:([\w.-]+)@)?(\[[^\]]+\]|[\w.-]+)(?::(\d+)|\s+-p\s+(\d+))?$/,
    );
  if (!m) return;
  const port = Number(m[1] || m[4] || m[5] || 22);
  if (port > 65535 || port < 1 || m[3].startsWith('-')) return;
  return {
    name: m[3],
    username: m[2] || null,
    target: m[3].replace(/^\[|\]$/g, ''),
    port,
  };
}
