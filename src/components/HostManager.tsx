import { VaultToolbar } from './VaultToolbar';
import { useEffect, useState } from 'react';
import {
  Tags,
  Grid2X2,
  List,
  RefreshCw,
  SquareTerminal,
  Plus,
  Check,
  UserRound,
  LockKeyhole,
  Tag,
  TextCursorInput,
  Network,
  ArrowLeft,
  ArrowDown,
  Trash2,
} from 'lucide-react';
import {
  backend,
  desktop,
  type Host,
  type HostInventory,
  type TerminalRequest,
  type PublicKey,
  type Identity,
  type ResolvedHost,
} from '../lib/backend';
import { usePreferences } from '../lib/ui-store';
import { Button } from './ui/button';
import { Select } from './ui/Select';
import { AnchoredPopover } from './ui/AnchoredPopover';
import { PropertyPanel, useDiscardGuard } from './PropertyPanel';
import { KeyVault, type KeyMode } from './KeyVault';
import { HostIcon, HostSummary } from './HostIdentity';
import { Modal } from './Modal';
import { VaultCard } from './VaultCard';
const blank: Host = {
  id: '',
  name: '',
  target: '',
  username: null,
  port: 22,
  identityFile: null,
  identityId: null,
  proxyJump: null,
  group: '',
  source: 'app',
  tags: [],
};
type Props = {
  section: 'hosts' | 'keys';
  visible?: boolean;
  inventory?: HostInventory;
  error: string;
  refresh: () => Promise<void>;
  onLaunch: (r: TerminalRequest, title: string, host?: Host) => string | void;
  onReturn?: (section?: 'hosts' | 'keys') => void;
  groupFilter?: string;
};
export function HostManager(props: Props) {
  return (
    <div className="vault-manager-pages" hidden={props.visible === false}>
      <div hidden={props.section !== 'hosts'}>
        <HostLibrary {...props} onReturn={() => props.onReturn?.('hosts')} />
      </div>
      <div hidden={props.section !== 'keys'}>
        <KeyVault
          visible={props.section === 'keys'}
          onReturn={() => props.onReturn?.('keys')}
          inventory={props.inventory}
          onLaunch={(r, title) =>
            props.onLaunch(
              r,
              title,
              props.inventory?.hosts.find(
                (h) => 'hostId' in r && h.id === r.hostId,
              ),
            )
          }
        />
      </div>
    </div>
  );
}
function HostLibrary({
  inventory,
  error,
  refresh,
  onLaunch,
  groupFilter,
  onReturn,
}: Props) {
  const preferences = usePreferences();
  const [editorRevision, setEditorRevision] = useState(0);
  const [query, setQuery] = useState(''),
    [tags, setTags] = useState<string[]>([]),
    [editing, setEditing] = useState<Host | null>(null),
    [dirty, setDirty] = useState(false),
    [remove, setRemove] = useState<Host | null>(null),
    [actionError, setActionError] = useState('');
  const guard = useDiscardGuard(dirty);
  const hosts = inventory?.hosts ?? [],
    allTags = [...new Set(hosts.flatMap((h) => h.tags ?? []))];
  const filtered = hosts.filter(
    (h) =>
      (!groupFilter || h.group === groupFilter) &&
      (!tags.length || tags.some((t) => h.tags?.includes(t))) &&
      (h.name + ' ' + h.target + ' ' + (h.tags ?? []).join(' '))
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const open = (host: Host) =>
    guard.request(() => {
      setDirty(false);
      setEditorRevision((v) => v + 1);
      setEditing({ ...host });
    });
  return (
    <div className="host-editor-layout">
      <main className="host-library vault-library-page">
        <VaultToolbar
          query={query}
          onQuery={setQuery}
          placeholder="Search hosts"
          actions={
            <div className="host-toolbar-actions">
              <AnchoredPopover
                label="筛选标签"
                icon={<Tags size={16} />}
                active={!!tags.length}
              >
                <div className="tag-filter-heading">
                  <strong>标签</strong>
                  {!!tags.length && (
                    <button onClick={() => setTags([])}>清除</button>
                  )}
                </div>
                {allTags.length ? (
                  allTags.map((t) => (
                    <label className="tag-filter-option" key={t}>
                      <input
                        type="checkbox"
                        checked={tags.includes(t)}
                        onChange={(e) =>
                          setTags((s) =>
                            e.target.checked
                              ? [...s, t]
                              : s.filter((v) => v !== t),
                          )
                        }
                      />
                      {t}
                    </label>
                  ))
                ) : (
                  <div className="tag-empty-state">
                    <span>
                      <Tag size={23} fill="currentColor" strokeWidth={1.2} />
                    </span>
                    <strong>Add tags</strong>
                    <p>
                      Tags help you filter your hosts.
                      <br />
                      You can add a tag when editing a host.
                    </p>
                  </div>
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
              <button
                className="icon-button"
                aria-label="刷新主机"
                title="刷新主机"
                disabled={!desktop}
                onClick={() => void refresh()}
              >
                <RefreshCw size={15} />
              </button>
              <button
                className="icon-button"
                aria-label="打开本地终端"
                title="打开本地终端"
                disabled={!desktop}
                onClick={() => onLaunch({ type: 'local' }, 'Local Terminal')}
              >
                <SquareTerminal size={16} />
              </button>
              <Button
                size="sm"
                disabled={!desktop}
                onClick={() => open({ ...blank })}
              >
                <Plus size={14} />
                New Host
              </Button>
            </div>
          }
        />
        {(error || actionError) && (
          <div role="alert" className="inline-error">
            {error || actionError}
          </div>
        )}
        <div
          className={`host-grid ${preferences.hostView === 'list' ? 'host-list' : ''}`}
        >
          {editing && !editing.id && (
            <VaultCard
              title="New Host"
              icon={<Plus size={26} />}
              detail={<p>IP or Hostname</p>}
              selected
              onOpen={() => {}}
              onEdit={() => {}}
              actions={[]}
            />
          )}
          {filtered.map((h) => (
            <VaultCard
              key={h.id}
              title={h.name}
              icon={<HostIcon host={h} size={26} />}
              detail={<HostSummary host={h} />}
              selected={editing?.id === h.id}
              onOpen={() => onLaunch({ type: 'ssh', hostId: h.id }, h.name, h)}
              onEdit={() => open(h)}
              onSelect={
                editing
                  ? () => {
                      if (editing.id !== h.id) open(h);
                    }
                  : undefined
              }
              actions={[
                {
                  label: 'Quick Connect',
                  action: () =>
                    onLaunch({ type: 'ssh', hostId: h.id }, h.name, h),
                },
                { label: 'Edit host details', action: () => open(h) },
                {
                  label: 'Remove',
                  action: () => guard.request(() => setRemove(h)),
                  disabled: h.source === 'system',
                  danger: true,
                },
              ]}
            />
          ))}
        </div>
        {!filtered.length && (
          <p className="quiet-empty">{query ? '没有匹配的主机' : '暂无主机'}</p>
        )}
        {inventory?.warnings.map((w, i) => (
          <div key={i} className="inline-error">
            {w}
          </div>
        ))}
      </main>
      {editing && (
        <HostEditor
          key={(editing.id || 'new') + ':' + editorRevision}
          host={editing}
          inventory={inventory}
          onDirty={setDirty}
          onReturn={onReturn}
          onLaunch={onLaunch}
          onClose={() =>
            guard.request(() => {
              setEditing(null);
              setDirty(false);
            })
          }
          onSaved={async (host, connect) => {
            setDirty(false);
            await refresh();
            setEditing(null);
            if (connect)
              onLaunch({ type: 'ssh', hostId: host.id }, host.name, host);
          }}
        />
      )}
      {guard.confirmation}
      <Modal
        title="删除主机？"
        description="仅移除 Rovide 主机记录，不会删除 Identity、SSH Key 或真实文件。"
        open={!!remove}
        onClose={() => setRemove(null)}
      >
        <div className="dialog-actions">
          <Button variant="outline" onClick={() => setRemove(null)}>
            取消
          </Button>
          <Button
            onClick={() => {
              if (!remove) return;
              void backend
                .removeHost(remove.id)
                .then(refresh)
                .then(() => {
                  setRemove(null);
                  setEditing(null);
                  setDirty(false);
                })
                .catch((e) => setActionError(String(e)));
            }}
          >
            删除
          </Button>
        </div>
      </Modal>
    </div>
  );
}
function HostEditor({
  host,
  inventory,
  onClose,
  onSaved,
  onDirty,
  onReturn,
  onLaunch,
}: {
  host: Host;
  inventory?: HostInventory;
  onClose: () => void;
  onSaved: (h: Host, connect: boolean) => Promise<void>;
  onDirty: (dirty: boolean) => void;
  onReturn?: () => void;
  onLaunch: (r: TerminalRequest, title: string) => string | void;
}) {
  const [nestedDirty, setNestedDirty] = useState(false);
  const [value, setValue] = useState<Host>({ ...host }),
    [port, setPort] = useState(String(host.port ?? 22)),
    [keys, setKeys] = useState<PublicKey[]>([]),
    [identities, setIdentities] = useState<Identity[]>([]),
    [credentials, setCredentials] = useState(
      !!host.identityFile || !!host.identityId,
    ),
    [nested, setNested] = useState<KeyMode | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const readonly = host.source === 'system';
  const [password, setPassword] = useState('');
  const [subpage, setSubpage] = useState<
    'chain' | 'proxy' | 'environment' | null
  >(null);
  const [resolved, setResolved] = useState<ResolvedHost>();
  useEffect(() => {
    if (!readonly || !desktop) return;
    let active = true;
    void backend
      .resolveHost(host.id)
      .then((v) => {
        if (active) setResolved(v);
      })
      .catch((e) => {
        if (active) setError(String(e));
      });
    return () => {
      active = false;
    };
  }, [host.id, readonly]);
  const load = () => {
    if (desktop)
      void Promise.all([backend.keys(), backend.identities()])
        .then(([k, i]) => {
          setKeys(k);
          setIdentities(i);
        })
        .catch(() => setError('无法读取本机凭据'));
  };
  useEffect(load, []);
  useEffect(
    () =>
      onDirty(
        nestedDirty ||
          !!password ||
          JSON.stringify(value) !== JSON.stringify(host) ||
          port !== String(host.port ?? 22),
      ),
    [value, port, host, nestedDirty, password],
  );
  const set = (key: keyof Host, next: unknown) =>
    setValue((v) => ({ ...v, [key]: next }));
  const save = async (connect: boolean) => {
    setError('');
    if (!value.target.trim()) {
      setError('请输入 IP 或 Hostname');
      return;
    }
    if (!/^\d+$/.test(port) || +port < 1 || +port > 65535) {
      setError('SSH Port 范围为 1–65535');
      return;
    }
    setBusy(true);
    try {
      let result = host;
      if (!readonly)
        result = await backend.saveHost(
          {
            ...value,
            name: value.name.trim() || value.target.trim(),
            target: value.target.trim(),
            port: +port,
            tags: [
              ...new Set(
                (value.tags ?? []).map((t) => t.trim()).filter(Boolean),
              ),
            ],
          },
          password || undefined,
        );
      await onSaved(result, connect);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  if (nested)
    return (
      <KeyVault
        embedded
        initialMode={nested}
        inventory={inventory}
        onReturn={onReturn}
        onDirty={setNestedDirty}
        onLaunch={onLaunch}
        onBack={() => {
          setNested(null);
          setNestedDirty(false);
          load();
        }}
        onPick={(key) => {
          setValue((v) => ({
            ...v,
            identityId: null,
            identityFile: key.privatePath,
          }));
          setCredentials(true);
          setNestedDirty(false);
          setNested(null);
          load();
        }}
        onIdentity={(identity) => {
          setValue((v) => ({
            ...v,
            identityId: identity.id,
            identityFile: null,
            username: null,
          }));
          setCredentials(true);
          setNested(null);
          load();
        }}
      />
    );
  if (subpage === 'proxy' || subpage === 'environment')
    return (
      <HostOptionsPage
        page={subpage}
        host={value}
        onDirty={setNestedDirty}
        onBack={() => {
          setNestedDirty(false);
          setSubpage(null);
        }}
        onApply={(patch) => {
          setValue((v) => ({ ...v, ...patch }));
          setNestedDirty(false);
          setSubpage(null);
        }}
      />
    );
  if (subpage === 'chain')
    return (
      <PropertyPanel
        title="Host Chaining"
        source="Rovide Vault"
        onClose={() => setSubpage(null)}
        footer={<Button onClick={() => setSubpage(null)}>Done</Button>}
      >
        <button className="credential-add" onClick={() => setSubpage(null)}>
          <ArrowLeft size={14} />
          Host Properties
        </button>
        <p className="key-help">
          依次经过以下主机到达目标。每个节点使用自己的 SSH Identity
          和密钥；口令在终端提示中输入。
        </p>
        <div className="chain-nodes">
          {(value.jumpHosts ?? []).map((id, i) => (
            <div className="chain-node" key={i}>
              <span>{i + 1}</span>
              <Select
                label={'跳板 ' + (i + 1)}
                value={id}
                options={(inventory?.hosts ?? [])
                  .filter((h) => h.id !== host.id)
                  .map((h) => ({ value: h.id, label: h.name }))}
                onChange={(id) =>
                  set(
                    'jumpHosts',
                    (value.jumpHosts ?? []).map((v, j) => (j === i ? id : v)),
                  )
                }
              />
              <button
                className="icon-button"
                aria-label="移除跳板"
                onClick={() =>
                  set(
                    'jumpHosts',
                    value.jumpHosts?.filter((_, j) => i !== j),
                  )
                }
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          <button
            className="chain-add"
            onClick={() => {
              const candidate = inventory?.hosts.find(
                (h) => h.id !== host.id && !value.jumpHosts?.includes(h.id),
              );
              if (candidate) {
                set('jumpHosts', [...(value.jumpHosts ?? []), candidate.id]);
                set('proxyJump', null);
              } else setError('请先在 Hosts 中创建可用的跳板主机');
            }}
          >
            <Plus size={16} />
            Add host
          </button>
          <ArrowDown size={18} />
          <strong>{value.name || value.target || 'Destination'}</strong>
        </div>
        <label className="form-field">
          SSH Config 中的跳板别名（可选）
          <input
            value={value.proxyJump ?? ''}
            placeholder="user@jump-host:22"
            onChange={(e) => {
              set('proxyJump', e.target.value || null);
              set('jumpHosts', []);
            }}
          />
        </label>
        {error && (
          <div className="inline-error" role="alert">
            {error}
          </div>
        )}
      </PropertyPanel>
    );
  return (
    <PropertyPanel
      title={host.id ? 'Host Properties' : 'New Host'}
      source={
        readonly
          ? `Local SSH Config · ${inventory?.systemConfigPath ?? ''}`
          : 'Rovide Vault'
      }
      onClose={() => {
        if (!busy) onClose();
      }}
      actions={
        !readonly && (
          <button
            className="icon-button"
            title="Save Host"
            aria-label="Save Host"
            disabled={busy || !value.target.trim()}
            onClick={() => void save(false)}
          >
            <Check size={18} />
          </button>
        )
      }
      footer={
        <Button
          className="host-connect-button"
          disabled={busy || !value.target.trim()}
          onClick={() => void save(true)}
        >
          Connect
        </Button>
      }
    >
      {readonly && (
        <p className="key-help">本机 SSH Config 为只读来源，可查看并连接。</p>
      )}
      <section className="property-section property-address">
        <h3>Address</h3>
        <div>
          <HostIcon host={value} size={25} />
          <input
            aria-label="IP or Hostname"
            readOnly={readonly}
            placeholder="IP or Hostname"
            value={
              readonly ? (resolved?.hostname ?? value.target) : value.target
            }
            onChange={(e) => set('target', e.target.value)}
          />
        </div>
      </section>
      <section className="property-section">
        <h3>General</h3>
        <label className="icon-field">
          <TextCursorInput size={16} />
          <input
            aria-label="Label"
            disabled={readonly}
            value={value.name}
            placeholder="Label"
            maxLength={120}
            onChange={(e) => set('name', e.target.value)}
          />
        </label>
        <label className="icon-field">
          <Tag size={16} />
          <input
            aria-label="Tags"
            disabled={readonly}
            value={(value.tags ?? []).join(', ')}
            placeholder="Tags · 用逗号分隔"
            onChange={(e) => set('tags', e.target.value.split(/[,，]/))}
          />
        </label>
      </section>
      <section className="property-section">
        <h3>SSH & Credentials</h3>
        <label className="icon-field">
          <Network size={16} />
          <input
            aria-label="SSH Port"
            disabled={readonly}
            inputMode="numeric"
            value={readonly ? (resolved?.port ?? port) : port}
            placeholder="SSH Port · 22"
            onChange={(e) => setPort(e.target.value)}
          />
        </label>
        <label className="icon-field">
          <UserRound size={16} />
          <input
            aria-label="Username"
            disabled={readonly}
            value={
              readonly
                ? (resolved?.username ?? value.username ?? '')
                : (value.username ?? '')
            }
            placeholder="Username"
            onChange={(e) => set('username', e.target.value || null)}
          />
        </label>
        {!readonly && (
          <label className="icon-field">
            <LockKeyhole size={16} />
            <input
              aria-label="Password"
              type="password"
              autoComplete="new-password"
              value={password}
              placeholder={
                host.id ? 'Password · 留空保留已保存密码' : 'Password · 可选'
              }
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
        )}
        {readonly && (
          <label className="form-field">
            SSH Key files
            <textarea
              aria-label="SSH Key files"
              rows={4}
              readOnly
              value={resolved?.identityFiles.join('\n') ?? ''}
              placeholder="正在读取有效 SSH 配置…"
            />
          </label>
        )}
        {!readonly && (
          <button
            className="credential-add"
            onClick={() => setCredentials(!credentials)}
          >
            <Plus size={13} />
            SSH ID, Key
          </button>
        )}
        {!readonly && credentials && (
          <fieldset disabled={readonly} className="credential-picker">
            <label className="form-field">
              SSH Identity
              <Select
                label="SSH Identity"
                value={value.identityId ?? ''}
                onChange={(id) =>
                  setValue((v) => ({
                    ...v,
                    identityId: id || null,
                    identityFile: null,
                    username: null,
                  }))
                }
                options={[
                  { value: '', label: '独立配置 / SSH Config' },
                  ...identities.map((i) => ({
                    value: i.id,
                    label: i.name + ' · ' + i.username,
                  })),
                ]}
              />
            </label>
            <label className="form-field">
              SSH Key
              <Select
                label="Host SSH Key"
                value={value.identityFile ?? ''}
                onChange={(path) =>
                  setValue((v) => ({
                    ...v,
                    identityFile: path || null,
                    identityId: null,
                  }))
                }
                options={[
                  { value: '', label: 'SSH Agent / Config' },
                  ...keys.map((k) => ({ value: k.privatePath, label: k.name })),
                  ...(value.identityFile &&
                  !keys.some((k) => k.privatePath === value.identityFile)
                    ? [{ value: value.identityFile, label: value.identityFile }]
                    : []),
                ]}
              />
            </label>
            <div className="credential-links">
              <button onClick={() => setNested('identity')}>
                New Identity
              </button>
              <button onClick={() => setNested('import')}>Import Key</button>
              <button onClick={() => setNested('generate')}>
                Generate Key
              </button>
            </div>
          </fieldset>
        )}
      </section>
      {!readonly && (
        <>
          <section className="property-section">
            <h3>Host Chaining</h3>
            <button className="chain-entry" onClick={() => setSubpage('chain')}>
              <Network size={16} />
              <span>
                {value.jumpHosts?.length
                  ? value.jumpHosts.length + ' 个跳板节点'
                  : value.proxyJump || '通过跳板主机连接'}
              </span>
              <Plus size={15} />
            </button>
          </section>
          <section className="property-section">
            <button className="chain-entry" onClick={() => setSubpage('proxy')}>
              <Network size={16} />
              <span>Proxy</span>
              <small>{value.proxyCommand ? '已配置' : '未设置'}</small>
              <Plus size={14} />
            </button>
          </section>
          <section className="property-section">
            <button
              className="chain-entry"
              onClick={() => setSubpage('environment')}
            >
              <TextCursorInput size={16} />
              <span>Environment Variables</span>
              <small>
                {value.environment?.split('\n').filter(Boolean).length || 0}
              </small>
              <Plus size={14} />
            </button>
          </section>
          <section className="property-section">
            <h3>Character Encoding</h3>
            <input aria-label="Character Encoding" readOnly value="UTF-8" />
          </section>
        </>
      )}
      {error && (
        <div role="alert" className="inline-error">
          {error}
        </div>
      )}
    </PropertyPanel>
  );
}

function HostOptionsPage({
  page,
  host,
  onBack,
  onApply,
  onDirty,
}: {
  onDirty: (dirty: boolean) => void;
  page: 'proxy' | 'environment';
  host: Host;
  onBack: () => void;
  onApply: (patch: Partial<Host>) => void;
}) {
  const [proxy, setProxy] = useState(host.proxyCommand ?? '');
  const [variables, setVariables] = useState(() =>
    (host.environment ?? '')
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const i = line.indexOf('=');
        return { name: line.slice(0, i), value: line.slice(i + 1) };
      }),
  );
  const [dirty, setDirty] = useState(false);
  const guard = useDiscardGuard(dirty);
  useEffect(() => onDirty(dirty), [dirty]);
  const valid =
    page === 'proxy'
      ? !/[\r\n\0]/.test(proxy)
      : variables.every(
          (v) =>
            /^[A-Za-z_][A-Za-z0-9_]*$/.test(v.name) &&
            !/[\r\n\0]/.test(v.value),
        ) && new Set(variables.map((v) => v.name)).size === variables.length;
  const apply = () =>
    onApply(
      page === 'proxy'
        ? { proxyCommand: proxy.trim() || null }
        : {
            environment: variables
              .map((v) => v.name + '=' + v.value)
              .join('\n'),
          },
    );
  return (
    <>
      <PropertyPanel
        title={page === 'proxy' ? 'Proxy' : 'Environment Variables'}
        source="Host Properties"
        onClose={() => guard.request(onBack)}
        footer={
          <Button variant="outline" onClick={() => guard.request(onBack)}>
            返回
          </Button>
        }
        actions={
          <button
            className="icon-button"
            aria-label="应用配置"
            title="应用到 Host 草稿"
            disabled={!valid}
            onClick={apply}
          >
            <Check size={18} />
          </button>
        }
      >
        <button
          className="credential-add"
          onClick={() => guard.request(onBack)}
        >
          <ArrowLeft size={14} />
          Host Properties
        </button>
        {page === 'proxy' ? (
          <section className="property-section">
            <h3>SSH ProxyCommand</h3>
            <p className="key-help">
              使用本机已安装的代理程序连接目标主机。%h 和 %p 由 OpenSSH
              替换为目标地址与端口。此选项与 Host Chaining 互斥。
            </p>
            <textarea
              aria-label="ProxyCommand"
              rows={4}
              placeholder="例如 nc -x proxy:1080 %h %p"
              value={proxy}
              onChange={(e) => {
                setProxy(e.target.value);
                setDirty(true);
              }}
            />
          </section>
        ) : (
          <>
            <section className="property-section">
              <p className="key-help">
                为当前 Host 设置 SSH 环境变量。服务器需要允许
                AcceptEnv，常见允许项为 LANG、LC_*。
              </p>
              <button
                className="chain-add"
                onClick={() => {
                  setVariables((v) => [...v, { name: '', value: '' }]);
                  setDirty(true);
                }}
              >
                <Plus size={15} />
                Add a variable
              </button>
            </section>
            {variables.map((v, i) => (
              <section
                className="property-section environment-variable"
                key={i}
              >
                <h3>
                  Variable
                  <button
                    className="icon-button"
                    aria-label={'删除变量 ' + (i + 1)}
                    onClick={() => {
                      setVariables((v) => v.filter((_, j) => i !== j));
                      setDirty(true);
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                </h3>
                <input
                  aria-label={'变量名 ' + (i + 1)}
                  placeholder="Variable"
                  value={v.name}
                  onChange={(e) => {
                    setVariables((values) =>
                      values.map((v, j) =>
                        j === i ? { ...v, name: e.target.value } : v,
                      ),
                    );
                    setDirty(true);
                  }}
                />
                <input
                  aria-label={'变量值 ' + (i + 1)}
                  placeholder="Value"
                  value={v.value}
                  onChange={(e) => {
                    setVariables((values) =>
                      values.map((v, j) =>
                        j === i ? { ...v, value: e.target.value } : v,
                      ),
                    );
                    setDirty(true);
                  }}
                />
              </section>
            ))}
          </>
        )}
        {!valid && (
          <p role="alert" className="inline-error">
            {page === 'proxy'
              ? '代理命令不能包含换行'
              : '变量名需唯一，以字母或下划线开头；名称和值不能包含换行。'}
          </p>
        )}
      </PropertyPanel>
      {guard.confirmation}
    </>
  );
}
