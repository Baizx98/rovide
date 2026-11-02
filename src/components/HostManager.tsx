import { AnchoredPopover } from './ui/AnchoredPopover';
import { Tags } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  Grid2X2,
  List,
} from 'lucide-react';
import {
  backend,
  desktop,
  type Host,
  type HostInventory,
  type PublicKey,
  type TerminalRequest,
  type Identity,
} from '../lib/backend';
import { Button } from './ui/button';
import { Select } from './ui/Select';
import { Modal } from './Modal';
import { IdentityManager } from './IdentityManager';
import { HostIcon, HostSummary } from './HostIdentity';
import { SquareTerminal } from 'lucide-react';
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
  const [tags, setTags] = useState<string[]>([]);
  const [group, setGroup] = useState('');
  const [editing, setEditing] = useState<Host | null>(null);
  const [removing, setRemoving] = useState<Host | null>(null);
  const [keys, setKeys] = useState<PublicKey[]>([]);
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const [creatingKey, setCreatingKey] = useState(false);
  const [keyName, setKeyName] = useState('');
  const [uploading, setUploading] = useState<PublicKey | null>(null);
  const [uploadHost, setUploadHost] = useState('');
  const [copied, setCopied] = useState('');
  const hosts = inventory?.hosts ?? [];

  const filtered = hosts.filter(
    (h) =>
      (!group || (h.group || '未分组') === group) &&
      (!tags.length || tags.some((tag) => (h.tags ?? []).includes(tag))) &&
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
  const connect = (host: Host) =>
    onLaunch({ type: 'ssh', hostId: host.id }, host.name, host);
  useEffect(() => {
    if (groupFilter !== undefined) setGroup(groupFilter);
  }, [groupFilter]);
  return (
    <div className="host-library">
      <div className="library-toolbar host-unified-toolbar">
        {section === 'keys' && <h1>Keychain</h1>}
        <label className="library-search">
          <Search size={15} />
          <input
            aria-label={section === 'hosts' ? '搜索主机' : '搜索密钥'}
            placeholder="搜索"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <div className="host-toolbar-actions">
          {section === 'hosts' && (
            <>
              <AnchoredPopover
                label="筛选标签"
                icon={<Tags size={16} />}
                active={tags.length > 0}
              >
                <div className="tag-filter-heading">
                  <strong>标签</strong>
                  {tags.length > 0 && (
                    <button onClick={() => setTags([])}>清除</button>
                  )}
                </div>
                {![...new Set(hosts.flatMap((h) => h.tags ?? []))].length ? (
                  <p className="tag-filter-empty">
                    暂无标签，可在主机编辑面板中添加。
                  </p>
                ) : (
                  [...new Set(hosts.flatMap((h) => h.tags ?? []))].map(
                    (tag) => (
                      <label className="tag-filter-option" key={tag}>
                        <input
                          type="checkbox"
                          checked={tags.includes(tag)}
                          onChange={(e) =>
                            setTags((current) =>
                              e.target.checked
                                ? [...current, tag]
                                : current.filter((t) => t !== tag),
                            )
                          }
                        />
                        <span>{tag}</span>
                      </label>
                    ),
                  )
                )}
              </AnchoredPopover>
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
          <button
            className="icon-button"
            title="刷新"
            aria-label={section === 'hosts' ? '刷新主机' : '刷新密钥'}
            disabled={!desktop || busy}
            onClick={() => void (section === 'hosts' ? refresh() : loadKeys())}
          >
            <RefreshCw size={15} />
          </button>
          {section === 'hosts' && (
            <button
              className="icon-button"
              title="打开本地终端"
              aria-label="打开本地终端"
              disabled={!desktop}
              onClick={() => onLaunch({ type: 'local' }, 'Local Terminal')}
            >
              <SquareTerminal size={16} />
            </button>
          )}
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
            {section === 'hosts' ? 'New Host' : '生成密钥'}
          </Button>
        </div>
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
                  <span className="host-avatar">
                    <HostIcon host={host} size={26} />
                  </span>
                  <div className="host-card-copy">
                    <h2>{host.name}</h2>
                    <HostSummary host={host} />
                  </div>
                  <button
                    className="icon-button host-edit"
                    title="编辑主机"
                    aria-label={`编辑主机 ${host.name}`}
                    onDoubleClick={(e) => e.stopPropagation()}
                    onClick={() => setEditing({ ...host })}
                  >
                    <Pencil size={16} />
                  </button>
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
        onRemove={(host) => {
          setEditing(null);
          setRemoving(host);
        }}
      />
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
  onRemove,
}: {
  host: Host | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
  onRemove: (host: Host) => void;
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
      if (value.source === 'system')
        await backend.tags(value.id, value.tags ?? []);
      else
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
      description={
        host?.source === 'system'
          ? 'SSH Config 连接参数在原文件编辑；这里可保存标签。'
          : ''
      }
      open={!!host}
      onClose={onClose}
    >
      <form onSubmit={submit}>
        <fieldset
          disabled={value.source === 'system'}
          className="host-config-fields"
        >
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
                setValue((v) => ({
                  ...v,
                  identityFile: e.target.value || null,
                }))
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
          {field('identityFile', '私钥路径')}
        </fieldset>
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

        {error && (
          <div className="inline-error" role="alert">
            {error}
          </div>
        )}
        <div className="dialog-actions">
          {host?.id && host.source === 'app' && (
            <Button
              type="button"
              variant="outline"
              onClick={() => onRemove(host)}
            >
              <Trash2 size={13} />
              删除主机
            </Button>
          )}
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
