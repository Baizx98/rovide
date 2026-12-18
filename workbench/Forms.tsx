import { PathMap, ImportKeys } from './Studio';
import { HistorySync } from './HistorySync';
import { useState, useEffect, type ReactNode } from 'react';
import {
  ArrowLeft,
  Check,
  Cloud,
  History,
  KeyRound,
  Pencil,
  Plus,
  Server,
  Settings,
  Trash2,
} from 'lucide-react';
import { backend } from '../src/lib/backend';
import { request } from '../mobile/bridge';
import {
  phone,
  hosts,
  keys,
  prefs,
  inventory,
  clearLocal,
  storeHost,
  options,
  warn,
  save,
  update,
  routes,
  type Route,
  type Launch,
  type Machine,
  type Session,
} from './core';

export function Field({
  name,
  children,
}: {
  name: string;
  children: ReactNode;
}) {
  return (
    <label className="field">
      {name}
      {children}
    </label>
  );
}
export function Action({
  name,
  detail,
  children,
}: {
  name: string;
  detail?: string;
  children?: ReactNode;
}) {
  return (
    <div className="action">
      <div className="grow">
        <strong>{name}</strong>
        <small>{detail}</small>
      </div>
      {children}
    </div>
  );
}
export function Auth({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <select
      aria-label="登录私钥"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">默认身份或密码</option>
      {value && !keys.some((k) => k.privatePath === value) && (
        <option value={value}>已配置私钥</option>
      )}
      {keys.map((k) => (
        <option key={k.privatePath} value={k.privatePath}>
          {k.name}
        </option>
      ))}
    </select>
  );
}
const empty: Machine = {
  id: '',
  name: '',
  target: '',
  username: '',
  port: 22,
  identityFile: null,
  group: '',
  source: 'app',
};
const auth = (h: Machine) => (phone ? h.keyRef || '' : h.identityFile || '');
const keyPatch = (v: string) =>
  phone ? { keyRef: v } : { identityFile: v || null };
export function Hosts({
  initial,
  choose,
  launch,
  current,
  switchRoute,
  settings,
  done,
}: {
  initial?: Machine;
  choose: (h?: Machine) => void;
  launch: (spec: Partial<Launch>) => void;
  current?: Session;
  switchRoute: (r: Route) => void;
  settings: () => void;
  done: () => void;
}) {
  const [h, set] = useState<Machine>(initial || empty),
    [password, pass] = useState(''),
    [edit, change] = useState(!initial?.id),
    [idx, index] = useState(-1),
    [line, draft] = useState<Route>(routes(h)[0]),
    [confirm, ask] = useState(false),
    [busy, wait] = useState(false);
  const all = routes(h),
    ws = {
      routeName: '',
      routes: [] as Route[],
      sftp: 'manual',
      directory: '',
      ...h.workspace,
    };
  const locked = h.source === 'system';
  const active = current?.spec.host?.id === h.id ? current : undefined;
  const store = async (next: Machine, after?: 'save' | 'connect') => {
    if (
      !next.name.trim() ||
      !next.target.trim() ||
      !next.port ||
      !Number.isInteger(next.port) ||
      next.port < 1 ||
      next.port > 65535
    )
      return warn('请检查主机名称、地址与端口');
    wait(true);
    try {
      await storeHost(next, password);
      const saved = hosts.find((x) =>
        next.id ? x.id === next.id : x.name === next.name,
      );
      if (saved) {
        set(saved);
        change(false);
        index(-1);
        pass('');
        if (after === 'connect') launch({ host: saved });
        else if (after === 'save') done();
        else choose(saved);
      }
    } catch (e) {
      warn(e);
    } finally {
      wait(false);
    }
  };
  const apply = (list: Route[]) => {
    const [primary, ...others] = list;
    return store({
      ...h,
      target: primary.target,
      port: primary.port,
      jumpHosts: primary.jumpHosts,
      workspace: { ...ws, routeName: primary.name, routes: others },
    });
  };
  const jump = (r: Route) =>
    r.jumpHosts.length
      ? '经 ' +
        r.jumpHosts
          .map((id) => hosts.find((x) => x.id === id)?.name || '未知')
          .join(' → ')
      : r.name.toLowerCase() === 'frp'
        ? '端口转发'
        : '直连';
  const common = (
    <>
      <div className="endpoint31">
        <Field name="IP 或主机名">
          <input
            autoCapitalize="none"
            placeholder="域名或 IP 地址"
            onPaste={(e) => {
              const v = address(e.clipboardData.getData('text'));
              if (v) {
                e.preventDefault();
                draft({ ...line, target: v.target, port: v.port });
                if (!h.id)
                  set({
                    ...h,
                    username: v.username || h.username,
                    name: h.name || v.name,
                  });
              }
            }}
            value={line.target}
            onChange={(e) => draft({ ...line, target: e.target.value.trim() })}
          />
        </Field>
        <Field name="SSH 端口">
          <input
            type="number"
            min={1}
            max={65535}
            value={line.port || ''}
            onChange={(e) => draft({ ...line, port: +e.target.value })}
          />
        </Field>
      </div>
      <div className="journey32">
        <div className="row spread">
          <b>连接路径</b>
          <small>
            {line.jumpHosts.length ? line.jumpHosts.length + ' 个跳板' : '直连'}
          </small>
        </div>
        <PathMap
          line={line}
          remove={(id) =>
            draft({
              ...line,
              jumpHosts: line.jumpHosts.filter((v) => v !== id),
            })
          }
        />
        <select
          aria-label="添加跳板"
          value=""
          disabled={line.jumpHosts.length >= 8}
          onChange={(e) =>
            draft({ ...line, jumpHosts: [...line.jumpHosts, e.target.value] })
          }
        >
          <option value="" disabled>
            ＋ 添加跳板主机
          </option>
          {hosts
            .filter((x) => x.id !== h.id && !line.jumpHosts.includes(x.id))
            .map((x) => (
              <option key={x.id} value={x.id} disabled={!!x.jumpHosts?.length}>
                {x.name}
                {x.jumpHosts?.length ? ' · 已配置跳板' : ''}
              </option>
            ))}
        </select>
        {!hosts.some((x) => x.id !== h.id) && (
          <small>先添加一台可直连的主机，即可将其用作跳板。</small>
        )}
      </div>
      <Field name="线路名称">
        <input
          value={line.name}
          maxLength={30}
          placeholder="例如 校园网、Tailscale"
          onChange={(e) => draft({ ...line, name: e.target.value })}
        />
      </Field>
    </>
  );
  const submit = (connect: boolean) =>
    store(
      h.id
        ? h
        : {
            ...h,
            target: line.target,
            port: line.port,
            jumpHosts: line.jumpHosts,
            workspace: { ...ws, routeName: line.name || 'SSH' },
          },
      connect ? 'connect' : 'save',
    );
  if (idx >= 0)
    return (
      <>
        {common}

        <div className="row spread">
          <button onClick={() => index(-1)}>返回</button>
          {idx > 0 && idx < all.length && (
            <button
              className="warn"
              onClick={() => apply(all.filter((_, i) => i !== idx))}
            >
              删除线路
            </button>
          )}
          <button
            className="pri"
            disabled={
              busy ||
              !line.name.trim() ||
              !line.target ||
              line.port < 1 ||
              line.port > 65535 ||
              !Number.isInteger(line.port)
            }
            onClick={() => {
              all[idx] = line;
              void apply(all);
            }}
          >
            保存线路
          </button>
        </div>
      </>
    );
  if (edit)
    return (
      <>
        <div className="label32">基本信息</div>
        <Field name="主机名称">
          <input
            autoFocus
            value={h.name}
            maxLength={40}
            placeholder="输入名称或粘贴 SSH 命令"
            onPaste={(e) => {
              const value = e.clipboardData.getData('text');
              const v = address(value);
              if (!h.id && v && /[@: ]/.test(value)) {
                e.preventDefault();
                set({ ...h, name: v.name, username: v.username });
                draft({ ...line, target: v.target, port: v.port });
              }
            }}
            onChange={(e) => set({ ...h, name: e.target.value })}
          />
        </Field>
        {!h.id && common}
        <div className="label32">身份验证</div>
        <div className="auth32">
          <Field name="用户名">
            <input
              autoCapitalize="none"
              value={h.username || ''}
              onChange={(e) => set({ ...h, username: e.target.value || null })}
            />
          </Field>
          <Field name="登录私钥">
            <Auth
              value={auth(h)}
              onChange={(v) => set({ ...h, ...keyPatch(v) })}
            />
          </Field>
        </div>
        <details>
          <summary>密码与默认工作目录</summary>
          <Field name="保存密码（可选）">
            <input
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => pass(e.target.value)}
              placeholder="留空沿用已有配置"
            />
          </Field>
          <Field name="默认工作目录">
            <input
              value={ws.directory}
              placeholder="/data/work · 留空使用主目录"
              onChange={(e) =>
                set({ ...h, workspace: { ...ws, directory: e.target.value } })
              }
            />
          </Field>
        </details>
        <div className="row sticky31">
          <button
            className="border grow"
            disabled={busy}
            onClick={() => submit(false)}
          >
            保存
          </button>
          <button
            className="pri grow"
            disabled={busy}
            onClick={() => submit(true)}
          >
            保存并连接
          </button>
        </div>
        {h.id && (
          <Action name={confirm ? '确认移除主机？' : '主机资料'}>
            <button onClick={() => change(false)}>返回</button>
            <button
              className="warn"
              onClick={async () => {
                if (!confirm) return ask(true);
                try {
                  if (phone) await request('remove', { value: { id: h.id } });
                  else await backend.removeHost(h.id);
                  await inventory();
                  done();
                } catch (e) {
                  warn(e);
                }
              }}
            >
              {confirm ? '确认删除' : '移除'}
            </button>
          </Action>
        )}
      </>
    );
  return (
    <>
      <div className="machine">
        <div className="row">
          <Server />
          <strong className="grow">{h.name}</strong>
          <span className="tag">{all.length} 条线路</span>
          {!locked && (
            <button aria-label="编辑主机" onClick={() => change(true)}>
              <Pencil />
            </button>
          )}
        </div>
        <small>
          {h.username || '默认用户'} · {locked ? 'SSH Config · 只读' : 'SSH'}
        </small>
        {active?.spec.route && (
          <div className="activepath">
            当前 · {active.spec.route.name} · {jump(active.spec.route)}
            <br />
            <code>
              {active.spec.route.target}:{active.spec.route.port}
            </code>
          </div>
        )}
      </div>
      {!locked && (
        <Field name="登录私钥">
          <Auth
            value={auth(h)}
            onChange={(v) => store({ ...h, ...keyPatch(v) })}
          />
        </Field>
      )}
      <button className="link" onClick={settings}>
        <KeyRound />
        管理密钥库
      </button>
      <div className="row spread">
        <b>连接线路</b>
        {!locked && (
          <button
            className="purple"
            onClick={() => {
              index(all.length);
              draft({ name: '', target: '', port: 22, jumpHosts: [] });
            }}
          >
            <Plus />
            添加
          </button>
        )}
      </div>
      {all.map((r, i) => {
        const live =
          active?.online && active.spec.route && same(r, active.spec.route);
        return (
          <div key={i} className={'linecard ' + (live ? 'live' : '')}>
            <div className="row">
              <i className={'dot ' + (live ? '' : 'idle')} />
              <b className="grow">{r.name}</b>
              {!i && <span className="default">默认</span>}
              {!locked && (
                <button
                  onClick={() => {
                    index(i);
                    draft(r);
                  }}
                >
                  <Pencil />
                </button>
              )}
            </div>
            <code>
              {r.target}:{r.port}
            </code>
            {r.jumpHosts.length ? (
              <PathMap line={r} />
            ) : (
              <small>{jump(r)}</small>
            )}
            <div className="row spread">
              {i ? (
                <button
                  disabled={busy}
                  className="link"
                  onClick={() => apply([r, ...all.filter((x) => x !== r)])}
                >
                  设为默认
                </button>
              ) : (
                <span />
              )}
              {live ? (
                <b className="good">使用中</b>
              ) : (
                <button
                  className="border"
                  onClick={() =>
                    active ? switchRoute(r) : launch({ host: h, route: r })
                  }
                >
                  {'打开终端'}
                </button>
              )}
            </div>
          </div>
        );
      })}
      <small>默认线路用于下次新建。修改不会中断当前终端。</small>
      {!locked && (
        <>
          <div className="label">SFTP · 这台主机</div>
          <div className="choices">
            {['off', 'manual', 'auto'].map((v, i) => (
              <button
                key={v}
                className={(ws.sftp || 'manual') === v ? 'on' : ''}
                onClick={() => store({ ...h, workspace: { ...ws, sftp: v } })}
              >
                {['默认关闭', '手动打开', '默认打开'][i]}
              </button>
            ))}
          </div>
        </>
      )}
      <HostPrefs host={h} />
      <button className="wide pri" onClick={() => launch({ host: h })}>
        打开终端
      </button>
    </>
  );
}
export const same = (a: Route, b: Route) =>
  a.target === b.target &&
  a.port === b.port &&
  a.jumpHosts.join() === b.jumpHosts.join();

export function SettingsPage({
  tab,
  show,
  back,
  updates,
}: {
  updates: ReactNode;
  tab: string;
  show: (x: string) => void;
  back: () => void;
}) {
  const [pub, display] = useState(''),
    [busy, wait] = useState(false),
    [remove, confirm] = useState(''),
    [ready, reload] = useState(0);
  const configure = (patch: Partial<typeof prefs>) => {
    Object.assign(prefs, patch);
    save('prefs', prefs);
    reload(ready + 1);
    update();
  };
  async function key(op: string, k?: (typeof keys)[number]) {
    wait(true);
    try {
      if (op === 'remove' && k) {
        if (phone) await request('removeKey', { value: { id: k.id } });
        else await backend.removeKey(k.id!);
        confirm('');
      }
      await inventory();
    } catch (e) {
      warn(e);
    } finally {
      wait(false);
    }
  }
  return (
    <div className="pref">
      <header data-tauri-drag-region>
        <button className="border" onClick={back}>
          <ArrowLeft />
          返回工作台
        </button>
        <h2>设置</h2>
      </header>
      <div className="prefwrap">
        <nav>
          {['工作台', 'SSH 密钥库', '命令历史', '资料同步'].map((v, i) => (
            <button
              className={tab === v ? 'on' : ''}
              key={v}
              onClick={() => show(v)}
            >
              {[<Settings />, <KeyRound />, <History />, <Cloud />][i]}
              {v}
            </button>
          ))}
        </nav>
        <article className="body">
          <h2>{tab}</h2>
          {tab === '工作台' ? (
            <>
              {updates}
              <Action name="终端字号" detail={prefs.size + ' px'}>
                <button
                  className="border"
                  onClick={() =>
                    configure({ size: Math.max(10, prefs.size - 1) })
                  }
                >
                  −
                </button>
                <button
                  className="border"
                  onClick={() =>
                    configure({ size: Math.min(26, prefs.size + 1) })
                  }
                >
                  ＋
                </button>
              </Action>
              <Action name="连接欢迎信息">
                <button
                  className="on"
                  onClick={() => configure({ welcome: !prefs.welcome })}
                >
                  {prefs.welcome ? '开启' : '关闭'}
                </button>
              </Action>
              {!phone && (
                <>
                  <Action name="默认显示右侧监控">
                    <button
                      className="on"
                      onClick={() => configure({ monitor: !prefs.monitor })}
                    >
                      {prefs.monitor ? '显示' : '隐藏'}
                    </button>
                  </Action>
                  <Action
                    name="本地默认工作目录"
                    detail={prefs.home || '用户主目录'}
                  >
                    <button
                      onClick={() =>
                        backend
                          .pickTerminalFolder()
                          .then((v) => v && configure({ home: v }))
                          .catch(warn)
                      }
                    >
                      选择
                    </button>
                    <button onClick={() => configure({ home: '' })}>
                      重置
                    </button>
                  </Action>
                </>
              )}
              <pre style={{ fontSize: prefs.size }}>❯_ Rovide　$ pwd</pre>
            </>
          ) : tab === 'SSH 密钥库' ? (
            <>
              <ImportKeys />
              <h3>登录密钥 · {keys.length}</h3>
              {keys.map((k) => (
                <div className="keybox" key={k.privatePath}>
                  <Action name={k.name} detail={k.fingerprint}>
                    <button
                      className="border"
                      onClick={() =>
                        display(pub === k.privatePath ? '' : k.privatePath)
                      }
                    >
                      公钥
                    </button>
                    <button
                      className="warn"
                      disabled={busy}
                      title="移除密钥"
                      onClick={() =>
                        remove === k.privatePath
                          ? key('remove', k)
                          : confirm(k.privatePath)
                      }
                    >
                      {remove === k.privatePath ? '确认移除' : <Trash2 />}
                    </button>
                  </Action>
                  {pub === k.privatePath && (
                    <>
                      <div className="public32">
                        <small>SSH 公钥 · {k.publicKey?.split(' ')[0]}</small>
                        <pre>{k.publicKey}</pre>
                      </div>
                      <button
                        onClick={() =>
                          navigator.clipboard
                            .writeText(k.publicKey)
                            .then(() => warn('已复制公钥'))
                            .catch(warn)
                        }
                      >
                        复制公钥
                      </button>
                    </>
                  )}
                  <small>
                    {hosts
                      .filter((h) => auth(h) === k.privatePath)
                      .map((h) => h.name)
                      .join(' · ') || '未绑定'}
                  </small>
                </div>
              ))}
              <h3>主机登录私钥</h3>
              {hosts
                .filter((h) => h.source === 'app')
                .map((h) => (
                  <Action
                    key={h.id}
                    name={h.name}
                    detail={h.username || '默认用户'}
                  >
                    <label className="field">
                      <Auth
                        value={auth(h)}
                        onChange={(v) =>
                          storeHost({ ...h, ...keyPatch(v) }).catch(warn)
                        }
                      />
                    </label>
                  </Action>
                ))}
            </>
          ) : tab === '资料同步' ? (
            <Sync />
          ) : (
            <>
              <Action
                name="默认记录命令历史"
                detail="记录保留在本次应用运行中。可在主机上单独设置。"
              >
                <button
                  className="on"
                  onClick={() => configure({ history: !prefs.history })}
                >
                  {prefs.history ? '已开启' : '已关闭'}
                </button>
              </Action>
              <p>
                输入前缀显示建议，Tab 填入，Esc 收起。Ctrl Shift R
                打开最近命令。仅识别常见提示符。过滤无法识别所有敏感参数，私密操作请关闭记录。
              </p>
              <HistorySync />
              <Action name="本机临时记录">
                <button
                  onClick={() => {
                    clearLocal();
                    warn('已清空本机历史');
                  }}
                >
                  清空
                </button>
              </Action>
            </>
          )}
        </article>
      </div>
    </div>
  );
}

type Change = { name: string; id: string; action: string; conflict?: boolean };
export function Sync() {
  const [account, user] = useState(''),
    [endpoint, url] = useState('https://dav.jianguoyun.com/dav/'),
    [pw, password] = useState(''),
    [phrase, secret] = useState(''),
    [busy, wait] = useState(false),
    [note, say] = useState(''),
    [plan, preview] = useState<Change[]>(),
    [id, identify] = useState(''),
    [choices, pick] = useState<Record<string, 'local' | 'cloud'>>({});
  useEffect(() => {
    if (phone)
      void request('overview')
        .then((v) => user(v.account || ''))
        .catch(warn);
    else
      void backend
        .webdavSettings()
        .then((v) => {
          user(v.username);
          if (v.endpoint) url(v.endpoint);
        })
        .catch(warn);
  }, []);
  const run = async () => {
    wait(true);
    say('');
    try {
      if (plan) {
        if (phone) await request('commit', { choices });
        else
          await backend.commitWebdavSync(
            id,
            Object.entries(choices).map(([id, choice]) => ({ id, choice })),
          );
        preview(undefined);
        pick({});
        await inventory();
        say('同步完成');
      } else {
        if (phone)
          preview(
            await request<Change[]>('preview', {
              account,
              appPassword: pw,
              phrase,
            }),
          );
        else {
          await backend.saveWebdavSettings(endpoint, account, pw);
          await backend.enableWebdavSync(true);
          const v = await backend.previewWebdavSync(
            phrase,
            crypto.randomUUID(),
          );
          identify(v.id);
          preview(v.changes);
          say(v.warnings.join(' '));
        }
        password('');
        secret('');
      }
    } catch (e) {
      say(String(e));
      preview(undefined);
    } finally {
      wait(false);
    }
  };
  return (
    <>
      <div className="note">
        坚果云 · 加密同步主机、身份和密钥。tmux 会话通过 SSH 接续。
      </div>
      {plan ? (
        <>
          {plan.length === 0 && <p>两端内容一致</p>}
          {plan.map((c) => (
            <Action key={c.id} name={c.name} detail={c.action}>
              {(c.conflict || c.action === '冲突') && (
                <select
                  value={choices[c.id] || ''}
                  onChange={(e) =>
                    pick({
                      ...choices,
                      [c.id]: e.target.value as 'cloud' | 'local',
                    })
                  }
                >
                  <option value="">保留版本</option>
                  <option value="local">本机</option>
                  <option value="cloud">云端</option>
                </select>
              )}
            </Action>
          ))}
          <button
            onClick={() => {
              (phone ? request('cancel') : backend.cancelWebdavSync(id)).catch(
                warn,
              );
              preview(undefined);
              pick({});
            }}
          >
            取消预览
          </button>
        </>
      ) : (
        <>
          {!phone && (
            <Field name="WebDAV">
              <input value={endpoint} onChange={(e) => url(e.target.value)} />
            </Field>
          )}
          <Field name="账号">
            <input value={account} onChange={(e) => user(e.target.value)} />
          </Field>
          <Field name="应用密码">
            <input
              type="password"
              value={pw}
              onChange={(e) => password(e.target.value)}
            />
          </Field>
          <Field name="加密口令 · 至少 12 位">
            <input
              type="password"
              value={phrase}
              onChange={(e) => secret(e.target.value)}
            />
          </Field>
        </>
      )}
      <p>{note}</p>
      <button
        disabled={
          busy ||
          (!plan && phrase.length < 12) ||
          plan?.some(
            (c) => (c.conflict || c.action === '冲突') && !choices[c.id],
          )
        }
        className="wide pri"
        onClick={run}
      >
        {busy ? (
          '处理中…'
        ) : plan ? (
          <>
            <Check />
            确认同步
          </>
        ) : (
          '预览差异'
        )}
      </button>
    </>
  );
}

import { address } from './tmux';
function HostPrefs({ host }: { host: Machine }) {
  const p = options(host);
  function set(changes: Partial<typeof p>) {
    save('terminal:' + host.id, { ...p, ...changes });
    update();
  }
  return (
    <div className="stack">
      <Field name="默认打开方式">
        <select value={p.mode} onChange={(e) => set({ mode: e.target.value })}>
          <option value="ssh">普通终端</option>
          <option value="tmux">持久终端</option>
          <option value="ask">每次询问</option>
        </select>
      </Field>
      {(['auto', 'monitor', 'history'] as const).map((k, i) => (
        <label className="row spread" key={k}>
          {['连接后发现 tmux 会话', '自动打开监控', '记录命令历史'][i]}
          <input
            type="checkbox"
            checked={p[k]}
            onChange={() => set({ [k]: !p[k] })}
          />
        </label>
      ))}
    </div>
  );
}
