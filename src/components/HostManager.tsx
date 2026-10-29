import { useEffect, useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Server,
  Trash2,
  Upload,
  Grid2X2,
  List,
  Tag,
} from 'lucide-react';
import {
  backend,
  desktop,
  type Host,
  type HostInventory,
  type PublicKey,
  type ResolvedHost,
  type TerminalRequest,
  type Identity,
} from '../lib/backend';
import { Button } from './ui/button';
import { Select } from './ui/Select';
import { Modal } from './Modal';
import { IdentityManager } from './IdentityManager';
import { usePreferences } from '../lib/ui-store';

const blank: Host = {
  id: '',
  name: '',
  target: '',
  username: null,
  port: null,
  identityFile: null,
  group: '',
  source: 'app',
};
export function HostManager({
  section,
  inventory,
  error,
  refresh,
  onLaunch,
  groupFilter,
}: {
  section: 'hosts' | 'keys';
  inventory?: HostInventory;
  error: string;
  refresh: () => Promise<void>;
  onLaunch: (request: TerminalRequest, title: string, host?: Host) => void;
  groupFilter?: string;
}) {
  const [search, setSearch] = useState('');
  const preferences = usePreferences();
  const [tag, setTag] = useState('');
  const [tagging, setTagging] = useState<Host | null>(null);
  const [tagText, setTagText] = useState('');
  const [group, setGroup] = useState('');
  const [editing, setEditing] = useState<Host | null>(null);
  const [removing, setRemoving] = useState<Host | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [details, setDetails] = useState<{
    host: Host;
    config?: ResolvedHost;
    error?: string;
  } | null>(null);
  const [keys, setKeys] = useState<PublicKey[]>([]);
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const [creatingKey, setCreatingKey] = useState(false);
  const [keyName, setKeyName] = useState('');
  const [uploading, setUploading] = useState<PublicKey | null>(null);
  const [uploadHost, setUploadHost] = useState('');
  const [copied, setCopied] = useState('');
  const hosts = inventory?.hosts ?? [];
  const groups = [...new Set(hosts.map((h) => h.group || '未分组'))];
  const filtered = hosts.filter(
    (h) =>
      (!group || (h.group || '未分组') === group) &&
      (!tag || (h.tags ?? []).includes(tag)) &&
      `${h.name} ${h.target} ${h.group} ${(h.tags ?? []).join(' ')}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  const loadKeys = async () => {
    setActionError('');
    try {
      setKeys(await backend.keys());
    } catch (e) {
      setActionError(String(e));
    }
  };
  useEffect(() => {
    setSearch('');
    setGroup('');
    setActionError('');
    if (section === 'keys' && desktop) void loadKeys();
  }, [section]);
  const resolve = async (host: Host) => {
    setDetails({ host });
    setMenu(null);
    try {
      const config = await backend.resolveHost(host.id);
      setDetails((d) => (d?.host.id === host.id ? { host, config } : d));
    } catch (e) {
      setDetails((d) =>
        d?.host.id === host.id ? { host, error: String(e) } : d,
      );
    }
  };
  const connect = (host: Host) =>
    onLaunch({ type: 'ssh', hostId: host.id }, host.name, host);
  useEffect(() => {
    if (groupFilter !== undefined) setGroup(groupFilter);
  }, [groupFilter]);
  return (
    <div className="host-library">
      <header className="library-heading">
        <h1>{section === 'hosts' ? 'Hosts' : 'Keychain'}</h1>
        <div>
          <button
            className="icon-button"
            title="刷新"
            aria-label={section === 'hosts' ? '刷新主机' : '刷新密钥'}
            disabled={!desktop || busy}
            onClick={() => void (section === 'hosts' ? refresh() : loadKeys())}
          >
            <RefreshCw size={15} />
          </button>
          <Button
            size="sm"
            disabled={!desktop}
            onClick={() => {
              setActionError('');
              if (section === 'hosts') setEditing({ ...blank });
              else {
                setKeyName('');
                setCreatingKey(true);
              }
            }}
          >
            <Plus size={14} />
            {section === 'hosts' ? '新建主机' : '生成密钥'}
          </Button>
        </div>
      </header>
      <div className="library-toolbar">
        <label className="library-search">
          <Search size={15} />
          <input
            aria-label={section === 'hosts' ? '搜索主机' : '搜索密钥'}
            placeholder="搜索"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        {section === 'hosts' && groupFilter === undefined && (
          <select
            aria-label="主机分组"
            value={group}
            onChange={(e) => setGroup(e.target.value)}
          >
            <option value="">全部分组</option>
            {groups.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        )}
        {section === 'hosts' && (
          <>
            <Select
              label="按标签筛选"
              value={tag}
              onChange={setTag}
              options={[
                { value: '', label: '全部标签' },
                ...[...new Set(hosts.flatMap((h) => h.tags ?? []))].map(
                  (t) => ({ value: t, label: t }),
                ),
              ]}
            />
            <div className="view-switch">
              <button
                aria-label="网格展示"
                aria-pressed={preferences.hostView === 'grid'}
                onClick={() => preferences.set({ hostView: 'grid' })}
              >
                <Grid2X2 size={15} />
              </button>
              <button
                aria-label="列表展示"
                aria-pressed={preferences.hostView === 'list'}
                onClick={() => preferences.set({ hostView: 'list' })}
              >
                <List size={15} />
              </button>
            </div>
          </>
        )}
      </div>
      {!desktop && (
        <div className="library-notice">连接与本机配置需要桌面应用。</div>
      )}
      {error && (
        <div className="inline-error" role="alert">
          {error}
        </div>
      )}
      {actionError && (
        <div className="inline-error" role="alert">
          {actionError}
        </div>
      )}
      {section === 'hosts' ? (
        <>
          {!filtered.length ? (
            <div className="quiet-empty">
              {search
                ? '没有匹配的主机'
                : desktop
                  ? '暂无主机'
                  : '桌面应用将读取本机 SSH Config。'}
            </div>
          ) : (
            <div
              className={`host-grid ${preferences.hostView === 'list' ? 'host-list' : ''}`}
            >
              {filtered.map((host) => (
                <article
                  className="host-card"
                  key={host.id}
                  tabIndex={0}
                  aria-label={`SSH 主机 ${host.name}`}
                  onDoubleClick={() => connect(host)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && e.target === e.currentTarget)
                      connect(host);
                  }}
                >
                  <div className="host-card-top">
                    <span className="host-avatar">
                      <Server size={22} strokeWidth={1.6} />
                    </span>
                    <button
                      className="icon-button"
                      aria-label={`主机操作 ${host.name}`}
                      onClick={() => setMenu(menu === host.id ? null : host.id)}
                    >
                      <MoreHorizontal size={17} />
                    </button>
                  </div>
                  <h2>{host.name}</h2>
                  <div className="host-address">
                    {host.username ? `${host.username}@` : ''}
                    {host.target}
                    {host.port ? `:${host.port}` : ''}
                  </div>
                  <div className="host-card-bottom">
                    <span>
                      {host.source === 'system'
                        ? 'SSH Config'
                        : host.group || 'Rovide'}
                    </span>
                    <button
                      onClick={() => connect(host)}
                      className="connect-action"
                      aria-label={`连接 ${host.name}`}
                    >
                      连接
                    </button>
                  </div>
                  {!!host.tags?.length && (
                    <div className="host-tags">
                      {host.tags.map((t) => (
                        <button key={t} onClick={() => setTag(t)}>
                          {t}
                        </button>
                      ))}
                    </div>
                  )}
                  {menu === host.id && (
                    <>
                      <button
                        className="menu-dismiss"
                        aria-label="关闭主机菜单"
                        onClick={() => setMenu(null)}
                      />
                      <div className="host-menu">
                        <button onClick={() => void resolve(host)}>详情</button>
                        <button
                          onClick={() => {
                            setTagging(host);
                            setTagText((host.tags ?? []).join(', '));
                            setMenu(null);
                          }}
                        >
                          <Tag size={13} />
                          编辑标签
                        </button>
                        {host.source === 'system' && (
                          <button
                            onClick={() => {
                              setEditing({
                                ...host,
                                id: '',
                                source: 'app',
                                name: `${host.name} · Rovide`,
                              });
                              setMenu(null);
                            }}
                          >
                            复制到 Rovide 配置
                          </button>
                        )}
                        {host.source === 'app' && (
                          <>
                            <button
                              onClick={() => {
                                setEditing({ ...host });
                                setMenu(null);
                              }}
                            >
                              <Pencil size={13} />
                              编辑
                            </button>
                            <button
                              className="danger"
                              onClick={() => {
                                setRemoving(host);
                                setMenu(null);
                              }}
                            >
                              <Trash2 size={13} />
                              删除
                            </button>
                          </>
                        )}
                      </div>
                    </>
                  )}
                </article>
              ))}
            </div>
          )}
          {inventory?.warnings.map((warning, i) => (
            <div className="inline-error" key={i}>
              {warning}
            </div>
          ))}
        </>
      ) : (
        <>
          <IdentityManager />
          {!keys.length ? (
            <div className="quiet-empty">暂无公钥</div>
          ) : (
            <div className="key-list">
              {keys
                .filter((k) =>
                  `${k.name} ${k.fingerprint}`
                    .toLowerCase()
                    .includes(search.toLowerCase()),
                )
                .map((key) => (
                  <div className="key-row" key={key.privatePath}>
                    <KeyRound size={20} />
                    <div>
                      <strong>{key.name}</strong>
                      <code title={key.fingerprint}>{key.fingerprint}</code>
                    </div>
                    <button
                      className="icon-button"
                      aria-label={`复制公钥 ${key.name}`}
                      onClick={() =>
                        void navigator.clipboard
                          .writeText(key.publicKey)
                          .then(() => setCopied(key.privatePath))
                          .catch((e) => setActionError(String(e)))
                      }
                    >
                      {copied === key.privatePath ? (
                        <Check size={15} />
                      ) : (
                        <Copy size={15} />
                      )}
                    </button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setUploading(key);
                        setUploadHost(hosts[0]?.id ?? '');
                      }}
                    >
                      <Upload size={13} />
                      上传
                    </Button>
                  </div>
                ))}
            </div>
          )}
        </>
      )}
      <HostEditor
        host={editing}
        onClose={() => setEditing(null)}
        onSaved={refresh}
      />
      <Modal
        title="主机标签"
        description={tagging?.name ?? ''}
        open={!!tagging}
        onClose={() => setTagging(null)}
      >
        <label className="form-field">
          以逗号分隔
          <input value={tagText} onChange={(e) => setTagText(e.target.value)} />
        </label>
        <div className="dialog-actions">
          <Button
            disabled={busy}
            onClick={() => {
              if (!tagging) return;
              setBusy(true);
              void backend
                .tags(tagging.id, [
                  ...new Set(
                    tagText
                      .split(/[,，]/)
                      .map((t) => t.trim())
                      .filter(Boolean),
                  ),
                ])
                .then(refresh)
                .then(() => setTagging(null))
                .catch((e) => setActionError(String(e)))
                .finally(() => setBusy(false));
            }}
          >
            保存
          </Button>
        </div>
        {actionError && <div className="inline-error">{actionError}</div>}
      </Modal>
      <Modal
        title="删除主机？"
        description={removing?.name ?? ''}
        open={!!removing}
        onClose={() => setRemoving(null)}
      >
        <div className="dialog-actions">
          <Button variant="outline" onClick={() => setRemoving(null)}>
            取消
          </Button>
          <Button
            disabled={busy}
            onClick={async () => {
              if (!removing) return;
              setBusy(true);
              try {
                await backend.removeHost(removing.id);
                setRemoving(null);
                await refresh();
              } catch (e) {
                setActionError(String(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            删除
          </Button>
        </div>
      </Modal>
      <Modal
        title={details?.host.name ?? '主机详情'}
        description=""
        open={!!details}
        onClose={() => setDetails(null)}
      >
        {details?.config ? (
          <dl className="host-detail">
            <dt>地址</dt>
            <dd>{details.config.hostname}</dd>
            <dt>用户名</dt>
            <dd>{details.config.username}</dd>
            <dt>端口</dt>
            <dd>{details.config.port}</dd>
            <dt>密钥路径</dt>
            <dd>
              {details.config.identityFiles.map((p) => (
                <code key={p}>{p}</code>
              ))}
            </dd>
            <dt>配置文件</dt>
            <dd>
              <code>
                {details.host.source === 'system'
                  ? inventory?.systemConfigPath
                  : inventory?.appConfigPath}
              </code>
            </dd>
          </dl>
        ) : (
          <div className={details?.error ? 'inline-error' : 'muted'}>
            {details?.error ?? '读取中…'}
          </div>
        )}
      </Modal>
      <Modal
        title="生成 SSH 密钥"
        description="保护口令将在终端中输入。"
        open={creatingKey}
        onClose={() => setCreatingKey(false)}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!/^[a-zA-Z0-9_-]{1,64}$/.test(keyName)) {
              setActionError('名称仅支持 1–64 位字母、数字、下划线和连字符。');
              return;
            }
            setCreatingKey(false);
            onLaunch({ type: 'keygen', name: keyName }, keyName);
          }}
        >
          <label className="form-field">
            名称
            <input
              required
              value={keyName}
              onChange={(e) => setKeyName(e.target.value)}
              placeholder="id_rovide"
            />
          </label>
          <div className="form-field">
            <span>类型</span>
            <span className="field-value">Ed25519</span>
          </div>
          <div className="dialog-actions">
            <Button type="submit">生成</Button>
          </div>
        </form>
      </Modal>
      <Modal
        title="上传公钥"
        description="将追加到目标账号的 authorized_keys，允许对应私钥登录。私钥不会上传。"
        open={!!uploading}
        onClose={() => setUploading(null)}
      >
        <div className="public-key-preview">
          <strong>{uploading?.name}</strong>
          <code>{uploading?.fingerprint}</code>
        </div>
        <label className="form-field">
          主机
          <select
            value={uploadHost}
            onChange={(e) => setUploadHost(e.target.value)}
          >
            <option value="" disabled>
              选择主机
            </option>
            {hosts.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
          </select>
        </label>
        <div className="dialog-actions">
          <Button variant="outline" onClick={() => setUploading(null)}>
            取消
          </Button>
          <Button
            disabled={!uploadHost}
            onClick={() => {
              if (!uploading) return;
              const h = hosts.find((h) => h.id === uploadHost);
              onLaunch(
                {
                  type: 'upload',
                  hostId: uploadHost,
                  privatePath: uploading.privatePath,
                },
                `上传 · ${h?.name}`,
                h,
              );
              setUploading(null);
            }}
          >
            确认上传
          </Button>
        </div>
      </Modal>
    </div>
  );
}
function HostEditor({
  host,
  onClose,
  onSaved,
}: {
  host: Host | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [value, setValue] = useState<Host>(blank);
  const [port, setPort] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [keys, setKeys] = useState<PublicKey[]>([]);
  const [identities, setIdentities] = useState<Identity[]>([]);
  useEffect(() => {
    if (host) {
      void backend
        .identities()
        .then(setIdentities)
        .catch(() => {});
      setValue({ ...host });
      setPort(host.port?.toString() ?? '');
      setError('');
      void backend
        .keys()
        .then(setKeys)
        .catch(() => {});
    }
  }, [host]);
  const field = (
    key:
      'name' | 'target' | 'username' | 'identityFile' | 'group' | 'proxyJump',
    label: string,
    placeholder = '',
    required = false,
  ) => (
    <label className="form-field">
      {label}
      <input
        required={required}
        value={value[key] ?? ''}
        onChange={(e) =>
          setValue((v) => ({ ...v, [key]: e.target.value || null }))
        }
        placeholder={placeholder}
      />
    </label>
  );
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (
      port &&
      (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535)
    ) {
      setError('端口范围为 1–65535。');
      return;
    }
    setError('');
    setBusy(true);
    try {
      await backend.saveHost({
        ...value,
        name: value.name?.trim() ?? '',
        target: value.target?.trim() ?? '',
        group: value.group ?? '',
        tags: [
          ...new Set((value.tags ?? []).map((t) => t.trim()).filter(Boolean)),
        ],
        port: port ? Number(port) : null,
      });
      await onSaved();
      onClose();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title={host?.id ? '编辑主机' : '新建主机'}
      description=""
      open={!!host}
      onClose={onClose}
    >
      <form onSubmit={submit}>
        {field('name', '名称', '', true)}
        {field('target', '地址', '主机名、IP 或 SSH 别名', true)}
        <div className="form-columns">
          {field('username', '用户名', '沿用 SSH 配置')}
          <label className="form-field">
            端口
            <input
              value={port}
              inputMode="numeric"
              onChange={(e) => setPort(e.target.value)}
              placeholder="沿用 SSH 配置"
            />
          </label>
        </div>
        <label className="form-field">
          标签
          <input
            value={(value.tags ?? []).join(', ')}
            onChange={(e) =>
              setValue((v) => ({
                ...v,
                tags: e.target.value.split(/[,，]/).map((t) => t.trim()),
              }))
            }
          />
        </label>
        <label className="form-field">
          Identity
          <Select
            label="主机 Identity"
            value={value.identityId ?? ''}
            onChange={(id) =>
              setValue((v) => ({
                ...v,
                identityId: id || null,
                username: null,
                identityFile: null,
              }))
            }
            options={[
              { value: '', label: '独立配置 / SSH Config' },
              ...identities.map((i) => ({
                value: i.id,
                label: `${i.name} · ${i.username}`,
              })),
            ]}
          />
        </label>
        {field(
          'proxyJump',
          '跳板 / ProxyJump',
          'user@jump-host:22 或 SSH Config 别名',
        )}
        <label className="form-field">
          密钥
          <select
            value={
              keys.some((k) => k.privatePath === value.identityFile)
                ? (value.identityFile ?? '')
                : ''
            }
            onChange={(e) =>
              setValue((v) => ({ ...v, identityFile: e.target.value || null }))
            }
          >
            <option value="">沿用 SSH 配置</option>
            {keys.map((k) => (
              <option value={k.privatePath} key={k.privatePath}>
                {k.name}
              </option>
            ))}
          </select>
        </label>
        <details className="advanced-options">
          <summary>自定义密钥路径</summary>
          {field('identityFile', '私钥路径')}
        </details>
        {error && (
          <div className="inline-error" role="alert">
            {error}
          </div>
        )}
        <div className="dialog-actions">
          <Button type="button" variant="outline" onClick={onClose}>
            取消
          </Button>
          <Button type="submit" disabled={busy}>
            保存
          </Button>
        </div>
      </form>
    </Modal>
  );
}
