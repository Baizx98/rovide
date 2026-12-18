import { promote, workspace, type Endpoint, type Route } from '../lib/routes';
export function Routes({
  host,
  update,
  choices,
}: {
  choices: { id: string; name: string }[];
  host: Endpoint;
  update: (x: Partial<Endpoint>) => void;
}) {
  const w = workspace(host);
  const set = (patch: Partial<typeof w>) =>
    update({ workspace: { ...w, ...patch } });
  function edit(i: number, patch: Partial<Route>) {
    set({ routes: w.routes.map((r, j) => (i === j ? { ...r, ...patch } : r)) });
  }
  return (
    <section className="route-editor">
      <label>
        默认线路 · 保存后用于新连接
        <input
          placeholder="校园网 / Tailscale / FRP"
          maxLength={30}
          value={w.routeName}
          onChange={(e) => set({ routeName: e.target.value })}
        />
      </label>
      {w.routes.map((r, i) => (
        <div className="endpoint" key={i}>
          <input
            aria-label="线路名"
            placeholder="线路名称"
            required
            maxLength={30}
            value={r.name}
            onChange={(e) => edit(i, { name: e.target.value })}
          />
          <input
            aria-label="线路地址"
            placeholder="IP / 域名"
            required
            value={r.target}
            onChange={(e) => edit(i, { target: e.target.value })}
          />
          <input
            aria-label="线路端口"
            type="number"
            min="1"
            max="65535"
            required
            value={r.port || ''}
            onChange={(e) => edit(i, { port: Number(e.target.value) })}
          />
          <select
            aria-label="备用线路跳板"
            value={r.jumpHosts.join(',')}
            onChange={(e) =>
              edit(i, { jumpHosts: e.target.value ? [e.target.value] : [] })
            }
          >
            <option value="">直连</option>
            {r.jumpHosts.length > 1 && (
              <option value={r.jumpHosts.join(',')}>保留跳板链</option>
            )}
            {choices.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!promote(host, i)}
            onClick={() => update(promote(host, i)!)}
          >
            设为默认{r.jumpHosts.length ? ' · 经跳板' : ''}
          </button>
          <button
            type="button"
            onClick={() => set({ routes: w.routes.filter((_, j) => j !== i) })}
          >
            移除
          </button>
        </div>
      ))}
      <button
        type="button"
        disabled={w.routes.length >= 16}
        onClick={() =>
          set({
            routes: [
              ...w.routes,
              { name: '', target: '', port: 22, jumpHosts: [] },
            ],
          })
        }
      >
        ＋ 添加备用线路
      </button>
      <label>
        远端起始目录
        <input
          placeholder="留空使用主目录，如 /data/work"
          value={w.directory}
          onChange={(e) => set({ directory: e.target.value })}
        />
      </label>
      <label>
        SFTP
        <select
          value={w.sftp || 'manual'}
          onChange={(e) => set({ sftp: e.target.value })}
        >
          <option value="manual">手动打开</option>
          <option value="off">默认关闭 · 打开前确认</option>
          <option value="auto">连接后打开</option>
        </select>
      </label>
    </section>
  );
}
