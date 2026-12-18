import { Routes } from '../src/components/Routes';
import type { Endpoint as RouteHost } from '../src/lib/routes';
import { useEffect, useState } from 'react';
import {
  ArrowUp,
  Check,
  FileDown,
  Folder,
  LockKeyhole,
  Upload,
} from 'lucide-react';
import type { Endpoint } from '../src/lib/quick-connect';
import { request, type Vault, type Host } from './bridge';

type Done = (state: Vault) => void;
export function HostForm({
  host,
  seed,
  vault,
  done,
}: {
  host?: Host;
  seed?: Endpoint;
  vault: Vault;
  done: Done;
}) {
  const [endpoint, update] = useState<RouteHost>({
    target: host?.target ?? seed?.target ?? '',
    port: host?.port ?? seed?.port ?? 22,
    jumpHosts: host?.jumpHosts ?? [],
    workspace: host?.workspace,
  });
  const [remove, setRemove] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form
      autoComplete="off"
      onSubmit={async (e) => {
        e.preventDefault();
        const fields = Object.fromEntries(new FormData(e.currentTarget));
        setBusy(true);
        try {
          done(
            await request(remove ? 'remove' : 'save', {
              value: {
                ...fields,
                workspace: endpoint.workspace,
                jumpHosts: endpoint.jumpHosts,
                id: host?.id ?? '',
                port: Number(fields.port),
                clearPassword: !!fields.clearPassword,
              },
            }),
          );
        } catch (e) {
          setError((e as Error).message);
          setBusy(false);
        }
      }}
    >
      {remove ? (
        <p>
          移除「{host?.name}
          」及其保存的密码？下次同步可将此删除操作同步到其他设备。
        </p>
      ) : (
        <>
          <label>
            名称
            <input
              name="name"
              required
              maxLength={120}
              placeholder="例如 工作站"
              defaultValue={host?.name ?? seed?.target}
            />
          </label>
          <div className="pair">
            <label>
              地址
              <input
                name="target"
                autoCapitalize="none"
                spellCheck={false}
                required
                placeholder="主机名或 IP"
                value={endpoint.target}
                onChange={(e) =>
                  update({ ...endpoint, target: e.target.value })
                }
              />
            </label>
            <label>
              端口
              <input
                name="port"
                type="number"
                min={1}
                max={65535}
                required
                value={endpoint.port || ''}
                onChange={(e) =>
                  update({ ...endpoint, port: Number(e.target.value) })
                }
              />
            </label>
          </div>
          <Routes
            choices={vault.hosts.filter((h) => h.id !== host?.id)}
            host={endpoint}
            update={(patch) => update({ ...endpoint, ...patch })}
          />
          <label>
            默认线路跳板
            <select
              value={endpoint.jumpHosts?.join(',') || ''}
              onChange={(e) =>
                update({
                  ...endpoint,
                  jumpHosts: e.target.value ? [e.target.value] : [],
                })
              }
            >
              <option value="">直连</option>
              {(endpoint.jumpHosts?.length ?? 0) > 1 && (
                <option value={endpoint.jumpHosts!.join(',')}>
                  保留多级跳板
                </option>
              )}
              {vault.hosts
                .filter((h) => h.id !== host?.id)
                .map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            用户名
            <input
              name="username"
              autoCapitalize="none"
              spellCheck={false}
              required
              defaultValue={host?.username ?? seed?.username}
            />
          </label>
          <label>
            分组
            <input
              name="group"
              placeholder="未分组"
              defaultValue={host?.group}
            />
          </label>
          <label>
            私钥
            <select name="keyRef" defaultValue={host?.keyRef}>
              <option value="">默认身份或密码</option>
              {vault.keys.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            保存密码（可选）
            <input
              name="password"
              type="password"
              autoComplete="new-password"
              placeholder={
                host?.hasPassword ? '已保存，留空保留' : '不保存时连接前询问'
              }
            />
          </label>
          {host?.hasPassword && (
            <label className="row">
              <input type="checkbox" name="clearPassword" />
              清除原密码
            </label>
          )}
        </>
      )}
      {error && <p className="error">{error}</p>}
      <button className={remove ? 'primary danger' : 'primary'} disabled={busy}>
        {remove ? '确认移除' : '保存主机'}
      </button>
      {host && (
        <button
          className="wide"
          type="button"
          onClick={() => setRemove(!remove)}
        >
          {remove ? '取消' : '移除主机'}
        </button>
      )}
    </form>
  );
}

type Change = { id: string; name: string; action: string };
export function Sync({
  vault,
  done,
  lock,
}: {
  vault: Vault;
  done: Done;
  lock: (busy: boolean) => void;
}) {
  const [changes, plan] = useState<Change[]>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [choices, choose] = useState<Record<string, string>>({});
  useEffect(
    () => () => {
      void request('cancel').catch(() => {});
    },
    [],
  );
  return (
    <form
      autoComplete="off"
      onSubmit={async (e) => {
        e.preventDefault();
        setError('');
        setBusy(true);
        lock(true);
        try {
          if (!changes)
            plan(
              await request<Change[]>(
                'preview',
                Object.fromEntries(new FormData(e.currentTarget)),
              ),
            );
          else done(await request('commit', { choices }));
        } catch (e) {
          setError((e as Error).message);
          plan(undefined);
          choose({});
        } finally {
          setBusy(false);
          lock(false);
        }
      }}
    >
      <div className="note">
        <LockKeyhole size={19} />
        <div>
          端到端加密 · WebDAV
          <small>dav.jianguoyun.com/dav/rovide/vault.enc</small>
        </div>
      </div>
      <div hidden={!!changes}>
        <p>
          同步主机、身份、保存的密码及托管密钥。请在坚果云网页版的「账户信息 →
          安全选项」生成第三方应用密码。
        </p>
        <label>
          坚果云账号
          <input
            required
            name="account"
            autoCapitalize="none"
            inputMode="email"
            defaultValue={vault.account}
          />
        </label>
        <label>
          应用密码
          <input
            name="appPassword"
            type="password"
            required
            autoComplete="off"
          />
        </label>
        <label>
          资料库加密口令
          <input
            name="phrase"
            type="password"
            minLength={12}
            placeholder="至少 12 个字符，与 Windows 端相同"
            required
            autoComplete="off"
          />
        </label>
        <p>首次使用请自行设置并备份口令。忘记后无法恢复云端数据。</p>
      </div>
      {changes && (
        <>
          <h3>
            {changes.length ? '待同步 · ' + changes.length : '两端内容一致'}
          </h3>
          {changes.map((c) => (
            <div key={c.id} className="change">
              <strong>{c.name}</strong>
              <small>
                {c.id.split(':')[0]} · {c.action}
              </small>
              {c.action === '冲突' && (
                <select
                  required
                  value={choices[c.id] ?? ''}
                  onChange={(e) =>
                    choose({ ...choices, [c.id]: e.target.value })
                  }
                >
                  <option value="">选择要保留的版本</option>
                  <option value="local">以本机为准</option>
                  <option value="cloud">以云端为准</option>
                </select>
              )}
            </div>
          ))}
        </>
      )}
      {error && <p className="error">{error}</p>}
      <button className="primary" disabled={busy}>
        {busy ? '处理中…' : changes ? '确认同步' : '预览差异'}
      </button>
      {changes && (
        <button
          className="wide"
          type="button"
          disabled={busy}
          onClick={() => {
            plan(undefined);
            choose({});
            void request('cancel');
          }}
        >
          返回修改
        </button>
      )}
    </form>
  );
}
type Entry = { directory: boolean; name: string; size: number };
type Listing = { path: string; entries: Entry[] };
export function Files({ session }: { session: string }) {
  const [dir, set] = useState<Listing>({ path: '', entries: [] });
  const [message, notice] = useState('');
  const [busy, lock] = useState(false);
  const [name, rename] = useState('');
  async function run(path: string, op = 'files', name = '') {
    lock(true);
    notice('');
    try {
      if (op !== 'files') {
        if (!(await request<boolean>(op, { path, name, session }))) return;
        notice('传输完成 · ' + name);
        if (op === 'download') return;
        rename('');
      }
      set(await request<Listing>('files', { session, path }));
    } catch (e) {
      notice((e as Error).message);
    } finally {
      lock(false);
    }
  }
  useEffect(() => {
    void run('');
  }, []);
  return (
    <>
      <div className="row">
        <button
          disabled={busy || dir.path === '/'}
          onClick={() =>
            run(dir.path.slice(0, dir.path.lastIndexOf('/')) || '/')
          }
        >
          <ArrowUp size={18} />
        </button>
        <code>{dir.path}</code>
      </div>
      <div className="row">
        <input
          placeholder="上传后的文件名"
          value={name}
          onChange={(e) => rename(e.target.value)}
        />
        <button
          disabled={!name || busy}
          onClick={() => run(dir.path, 'upload', name)}
        >
          <Upload size={18} />
          上传
        </button>
      </div>
      {busy ? <p>处理中…</p> : message && <p>{message}</p>}
      {!busy && dir.path && dir.entries.length === 0 && <p>空目录</p>}
      {dir.entries.map((f) => (
        <button
          className="line"
          key={f.name}
          disabled={busy}
          onClick={() =>
            run(
              dir.path.replace(/\/$/, '') + '/' + f.name,
              f.directory ? 'files' : 'download',
              f.name,
            )
          }
        >
          {f.directory ? <Folder /> : <FileDown />}
          <span className="grow">{f.name}</span>
          {!f.directory && <small>{f.size} B</small>}
        </button>
      ))}
    </>
  );
}
export function SnippetForm({
  vault,
  index,
  done,
}: {
  vault: Vault;
  index: number;
  done: Done;
}) {
  const list = vault.snippets ?? [];
  const item = list[index];
  const [error, fail] = useState('');
  async function save(next: typeof list) {
    try {
      done(await request('snippets', { value: { snippets: next } }));
    } catch (e) {
      fail((e as Error).message);
    }
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const next = [...list];
        next[index] = {
          name: String(data.get('name')),
          command: String(data.get('command')),
        };
        void save(next);
      }}
    >
      <label>
        名称
        <input required name="name" defaultValue={item?.name} />
      </label>
      <label>
        单行命令
        <input
          name="command"
          autoCapitalize="none"
          spellCheck={false}
          required
          defaultValue={item?.command}
        />
      </label>
      <p>片段仅保存在本机，插入后请检查并按回车执行。</p>
      {error && <p className="error">{error}</p>}
      <button className="primary">
        <Check />
        保存片段
      </button>
      {item && (
        <button
          type="button"
          className="wide"
          onClick={() => save(list.filter((_, i) => i !== index))}
        >
          删除片段
        </button>
      )}
    </form>
  );
}
