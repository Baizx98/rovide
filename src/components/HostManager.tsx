import { useVaultTabs, panels, boardName } from '../lib/vault-tabs';
import { useDockStore } from '../lib/dock-store';
import { groups } from '../lib/dock';
import { VaultToolbar } from './VaultToolbar';
import { HostOptionsPage } from './HostOptionsPage';
import { useEffect, useState, useRef } from 'react';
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
  ChevronRight,
  Globe,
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
import { useVaultData, usePreferences } from '../lib/ui-store';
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
  const collapseAction = useRef<() => boolean>(() => false);
  const [draftId, setDraftId] = useState<string>();
  const preferences = usePreferences();
  const draftCards = useVaultData((s) => s.hostDrafts);
  const boardTabs = useVaultTabs();
  const boardLayouts = useDockStore((s) => s.layouts);
  const boards = boardTabs.scopes.filter(
    (id) => panels(boardLayouts[id]).length > 1,
  );
  const [usernameHost, setUsernameHost] = useState<Host | null>(null);
  const [username, setUsername] = useState('');
  const [emptyDiscard, setEmptyDiscard] = useState(false);
  const [editorRevision, setEditorRevision] = useState(0);
  const [query, setQuery] = useState(''),
    [tags, setTags] = useState<string[]>([]),
    [editing, setEditing] = useState<Host | null>(null),
    [preview, setPreview] = useState<Host | null>(null),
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
      setDraftId(host.id.startsWith('draft:') ? host.id : undefined);
      const next = { ...host, id: host.id.startsWith('draft:') ? '' : host.id };
      setEditing(next);
      setPreview(next);
    });
  const connectHost = (h: Host) => {
    if (h.id.startsWith('draft:') && !h.target) {
      open(h);
      return;
    }
    if (h.source === 'app' && !h.username && !h.identityId) {
      setUsernameHost(h);
      setUsername('');
      return;
    }
    if (h.id.startsWith('draft:')) {
      open(h);
      return;
    }
    onLaunch({ type: 'ssh', hostId: h.id }, h.name, h);
  };
  useEffect(() => {
    const edit = (e: Event) => {
      const h = hosts.find((h) => h.id === (e as CustomEvent).detail);
      if (h) open(h);
    };
    window.addEventListener('rovide:edit-host', edit);
    return () => window.removeEventListener('rovide:edit-host', edit);
  });
  const collapseDraft = () => {
    if (!editing || editing.id) return;
    if (!preview?.name.trim() && !preview?.target.trim()) {
      setEmptyDiscard(true);
      return;
    }
    if (collapseAction.current()) return;
    const id = draftId ?? 'draft:' + crypto.randomUUID();
    useVaultData.setState((s) => ({
      hostDrafts: [
        ...s.hostDrafts.filter((d) => d.id !== id),
        { ...preview!, id },
      ],
    }));
    setEditing(null);
    setDirty(false);
  };
  return (
    <div className="host-editor-layout">
      <main
        className="host-library vault-library-page"
        onClick={(e) => {
          if (
            e.target === e.currentTarget ||
            (e.target as HTMLElement).classList.contains('host-grid')
          )
            collapseDraft();
        }}
      >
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
              title={preview?.name || preview?.target || 'New Host'}
              icon={<HostIcon host={preview ?? editing} size={26} />}
              detail={<HostSummary host={preview ?? editing} />}
              selected
              onOpen={() => {}}
              onEdit={() => {}}
              actions={[]}
            />
          )}
          {draftCards
            .filter((h) => h.id !== draftId || !editing)
            .map((h) => (
              <VaultCard
                key={h.id}
                title={h.name || h.target}
                icon={<HostIcon host={h} size={26} />}
                detail={<p>Draft · {h.target}</p>}
                onOpen={() => connectHost(h)}
                onEdit={() => open(h)}
                actions={[]}
              />
            ))}
          {filtered.map((h) => (
            <VaultCard
              key={h.id}
              title={h.name}
              icon={<HostIcon host={h} size={26} />}
              detail={<HostSummary host={h} />}
              selected={editing?.id === h.id}
              onOpen={() => connectHost(h)}
              onEdit={() => open(h)}
              onSelect={
                editing
                  ? () => {
                      if (editing.id !== h.id) open(h);
                    }
                  : undefined
              }
              actions={[
                ...(boards.length
                  ? [
                      {
                        label: 'Add to Board',
                        action: () => {},
                        children: boards.map((scope, i) => ({
                          label: boardName(i),
                          action: () => {
                            const id = onLaunch(
                              { type: 'ssh', hostId: h.id },
                              h.name,
                              h,
                            );
                            if (typeof id !== 'string') return;
                            const source = useVaultTabs.getState().active;
                            const tree = useDockStore.getState().layouts[scope];
                            if (source && tree)
                              boardTabs.merge(
                                source,
                                'terminal:' + id,
                                scope,
                                groups(tree).at(-1)!.id,
                                'right',
                              );
                          },
                        })),
                      },
                    ]
                  : []),
                {
                  label: 'Quick Connect',
                  action: () => connectHost(h),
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
          onDraft={setPreview}
          collapseAction={collapseAction}
          onReturn={onReturn}
          onLaunch={onLaunch}
          onClose={() =>
            guard.request(() => {
              setEditing(null);
              setDirty(false);
            })
          }
          onSaved={async (host, connect) => {
            if (draftId)
              useVaultData.setState((s) => ({
                hostDrafts: s.hostDrafts.filter((d) => d.id !== draftId),
              }));
            setDirty(false);
            await refresh();
            setEditing(null);
            if (connect)
              onLaunch({ type: 'ssh', hostId: host.id }, host.name, host);
          }}
        />
      )}
      <Modal
        title="放弃编辑？"
        description="尚未填写主机名称或地址。"
        open={emptyDiscard}
        onClose={() => setEmptyDiscard(false)}
      >
        <div className="dialog-actions">
          <Button variant="outline" onClick={() => setEmptyDiscard(false)}>
            返回
          </Button>
          <Button
            onClick={() => {
              setEditing(null);
              setDirty(false);
              setEmptyDiscard(false);
            }}
          >
            Discard
          </Button>
        </div>
      </Modal>
      <Modal
        title="Username"
        description={usernameHost?.name ?? ''}
        open={!!usernameHost}
        onClose={() => setUsernameHost(null)}
      >
        <input
          aria-label="SSH Username"
          placeholder="Username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
        <div className="dialog-actions">
          <Button variant="outline" onClick={() => setUsernameHost(null)}>
            关闭
          </Button>
          <Button
            disabled={!username.trim()}
            onClick={() => {
              if (!usernameHost) return;
              void backend
                .saveHost({
                  ...usernameHost,
                  id: usernameHost.id.startsWith('draft:')
                    ? ''
                    : usernameHost.id,
                  name: usernameHost.name || usernameHost.target,
                  username: username.trim(),
                })
                .then(async (h) => {
                  await refresh();
                  setUsernameHost(null);
                  onLaunch({ type: 'ssh', hostId: h.id }, h.name, h);
                })
                .catch((e) => setActionError(String(e)));
            }}
          >
            继续并保存
          </Button>
        </div>
      </Modal>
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
  onDraft,
  collapseAction,
  onReturn,
  onLaunch,
}: {
  host: Host;
  inventory?: HostInventory;
  onClose: () => void;
  onSaved: (h: Host, connect: boolean) => Promise<void>;
  onDirty: (dirty: boolean) => void;
  onDraft: (host: Host) => void;
  collapseAction: { current: () => boolean };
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
  const [proxyPassword, setProxyPassword] = useState<string>();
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
          proxyPassword !== undefined ||
          JSON.stringify(value) !== JSON.stringify(host) ||
          port !== String(host.port ?? 22),
      ),
    [value, port, host, nestedDirty, password, proxyPassword],
  );
  useEffect(
    () => onDraft({ ...value, port: Number(port) || null }),
    [value, port, onDraft],
  );
  const set = (key: keyof Host, next: unknown) =>
    setValue((v) => ({ ...v, [key]: next }));
  const save = async (connect: boolean) => {
    setError('');
    if (!value.target.trim()) {
      setError('请输入主机地址');
      return;
    }
    if (!/^\d+$/.test(port) || +port < 1 || +port > 65535) {
      setError('端口范围：1–65535');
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
          proxyPassword,
        );
      await onSaved(result, connect);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  collapseAction.current = () => {
    if (value.target.trim()) {
      void save(false);
      return true;
    }
    if (password || proxyPassword) {
      setError('请输入地址以保存凭据');
      return true;
    }
    return false;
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
  if (subpage)
    return (
      <HostOptionsPage
        page={subpage}
        host={value}
        inventory={inventory}
        proxyPassword={proxyPassword}
        onDirty={setNestedDirty}
        onBack={() => {
          setNestedDirty(false);
          setSubpage(null);
        }}
        onApply={(patch, secret) => {
          if (secret !== undefined) setProxyPassword(secret);
          setValue((v) => ({ ...v, ...patch }));
          setNestedDirty(false);
          setSubpage(null);
        }}
      />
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
      {readonly && <p className="key-help">SSH Config · 只读</p>}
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
            placeholder="Tags"
            onChange={(e) => set('tags', e.target.value.split(/[,，]/))}
          />
        </label>
      </section>
      <section className="property-section">
        <h3>SSH & Credentials</h3>
        <label className="host-port-line">
          <span>SSH on</span>
          <input
            aria-label="SSH Port"
            disabled={readonly}
            inputMode="numeric"
            value={readonly ? (resolved?.port ?? port) : port}
            placeholder="22"
            onChange={(e) => setPort(e.target.value)}
          />
          <span>port</span>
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
              placeholder="Password"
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
              placeholder="读取中…"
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
                  { value: '', label: 'SSH Config' },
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
        <section className="property-section host-options-group">
          <button
            className={
              'host-option-field ' +
              (value.jumpHosts?.length || value.proxyJump ? 'configured' : '')
            }
            onClick={() => setSubpage('chain')}
            title="Host Chaining"
          >
            <Network size={16} />
            <span>
              {value.jumpHosts?.length
                ? value.jumpHosts
                    .map(
                      (id) =>
                        inventory?.hosts.find((h) => h.id === id)?.name ?? id,
                    )
                    .join(' → ')
                : value.proxyJump || 'Host Chaining'}
            </span>
            <ChevronRight size={14} />
          </button>
          <button
            className={
              'host-option-field ' +
              (value.proxy || value.proxyCommand ? 'configured' : '')
            }
            onClick={() => setSubpage('proxy')}
            title="Proxy"
          >
            <Globe size={16} />
            <span>
              {value.proxy
                ? value.proxy.protocol.toUpperCase() +
                  ' · ' +
                  value.proxy.hostname +
                  ':' +
                  value.proxy.port
                : value.proxyCommand
                  ? 'ProxyCommand'
                  : 'Proxy'}
            </span>
            <ChevronRight size={14} />
          </button>
          <button
            className={
              'host-option-field ' + (value.environment ? 'configured' : '')
            }
            onClick={() => setSubpage('environment')}
            title="Environment Variables"
          >
            <TextCursorInput size={16} />
            <span>
              {value.environment
                ? value.environment.split('\n').filter(Boolean).join(' · ')
                : 'Environment Variables'}
            </span>
            <ChevronRight size={14} />
          </button>
          <label className="host-option-field encoding-field">
            <Globe size={16} />
            <select aria-label="Character Encoding" defaultValue="utf-8">
              <option value="utf-8">UTF-8</option>
            </select>
          </label>
        </section>
      )}
      {error && (
        <div role="alert" className="inline-error">
          {error}
        </div>
      )}
    </PropertyPanel>
  );
}

export function TerminalHostEditor({
  host,
  inventory,
  onClose,
  onSaved,
  onLaunch,
}: {
  host: Host;
  inventory?: HostInventory;
  onClose: () => void;
  onSaved: (host: Host, connect: boolean) => Promise<void>;
  onLaunch: Props['onLaunch'];
}) {
  const [dirty, setDirty] = useState(false);
  const guard = useDiscardGuard(dirty);
  const collapseAction = useRef<() => boolean>(() => false);
  return (
    <>
      <HostEditor
        key={host.id}
        host={host}
        inventory={inventory}
        onClose={() => guard.request(onClose)}
        onSaved={onSaved}
        onDirty={setDirty}
        onDraft={() => {}}
        collapseAction={collapseAction}
        onLaunch={onLaunch}
      />
      {guard.confirmation}
    </>
  );
}
