import { useEffect, useState } from 'react';
import {
  Search,
  Tags,
  Grid2X2,
  List,
  RefreshCw,
  SquareTerminal,
  Plus,
  Pencil,
  MoreHorizontal,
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
} from '../lib/backend';
import { usePreferences } from '../lib/ui-store';
import { Button } from './ui/button';
import { Select } from './ui/Select';
import { AnchoredPopover } from './ui/AnchoredPopover';
import { PropertyPanel, useDiscardGuard } from './PropertyPanel';
import { KeyVault, type KeyMode } from './KeyVault';
import { HostIcon, HostSummary } from './HostIdentity';
import { Modal } from './Modal';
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
  inventory?: HostInventory;
  error: string;
  refresh: () => Promise<void>;
  onLaunch: (r: TerminalRequest, title: string, host?: Host) => string | void;
  onReturn?: (section?: 'hosts' | 'keys') => void;
  groupFilter?: string;
};
export function HostManager(props: Props) {
  return (
    <div className="vault-manager-pages">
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
      <main className="host-library">
        <div className="library-toolbar host-unified-toolbar">
          <label className="library-search">
            <Search size={15} />
            <input
              aria-label="搜索主机"
              placeholder="Search hosts"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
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
                <p className="tag-filter-empty">
                  暂无标签，可在主机编辑面板中添加。
                </p>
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
        </div>
        {(error || actionError) && (
          <div role="alert" className="inline-error">
            {error || actionError}
          </div>
        )}
        <div
          className={`host-grid ${preferences.hostView === 'list' ? 'host-list' : ''}`}
        >
          {filtered.map((h) => (
            <article
              key={h.id}
              className={`host-card ${editing?.id === h.id ? 'selected' : ''}`}
              tabIndex={0}
              aria-label={`SSH 主机 ${h.name}`}
              onDoubleClick={() =>
                onLaunch({ type: 'ssh', hostId: h.id }, h.name, h)
              }
              onKeyDown={(e) => {
                if (e.key === 'Enter' && e.target === e.currentTarget)
                  onLaunch({ type: 'ssh', hostId: h.id }, h.name, h);
              }}
            >
              <span className="host-avatar">
                <HostIcon host={h} size={26} />
              </span>
              <div className="host-card-copy">
                <h2>{h.name}</h2>
                <HostSummary host={h} />
              </div>
              <button
                className="icon-button host-edit"
                title="编辑主机"
                aria-label={`编辑主机 ${h.name}`}
                onDoubleClick={(e) => e.stopPropagation()}
                onClick={() => open(h)}
              >
                <Pencil size={16} />
              </button>
            </article>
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
          onRemove={() => {
            setRemove(editing);
          }}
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
  onRemove,
  onReturn,
  onLaunch,
}: {
  host: Host;
  inventory?: HostInventory;
  onClose: () => void;
  onSaved: (h: Host, connect: boolean) => Promise<void>;
  onDirty: (dirty: boolean) => void;
  onRemove: () => void;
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
          JSON.stringify(value) !== JSON.stringify(host) ||
          port !== String(host.port ?? 22),
      ),
    [value, port, host, nestedDirty],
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
      if (readonly) {
        await backend.tags(host.id, [
          ...new Set((value.tags ?? []).map((t) => t.trim()).filter(Boolean)),
        ]);
      } else
        result = await backend.saveHost({
          ...value,
          name: value.name.trim() || value.target.trim(),
          target: value.target.trim(),
          port: +port,
          group: value.group || '',
          tags: [
            ...new Set((value.tags ?? []).map((t) => t.trim()).filter(Boolean)),
          ],
        });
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
  return (
    <PropertyPanel
      title={host.id ? 'Host Properties' : 'New Host'}
      source={
        readonly
          ? `Local SSH Config · ${inventory?.systemConfigPath ?? ''}`
          : 'Rovide · Local Vault'
      }
      onClose={() => {
        if (!busy) onClose();
      }}
      actions={
        <AnchoredPopover label="主机操作" icon={<MoreHorizontal size={16} />}>
          <p className="key-help">Host 只引用凭据，不保存私钥材料。</p>
          {host.id && !readonly && (
            <button
              className="key-menu-action danger"
              data-dismiss-popover
              onClick={onRemove}
            >
              <Trash2 size={13} />
              删除主机记录
            </button>
          )}
        </AnchoredPopover>
      }
      footer={
        <>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => void save(false)}
          >
            Save Host
          </Button>
          <Button
            disabled={busy || !value.target.trim()}
            onClick={() => void save(true)}
          >
            Connect
          </Button>
        </>
      }
    >
      {readonly && (
        <p className="key-help">
          连接参数由本机 SSH Config 管理。这里可编辑标签并连接，原文件保持不变。
        </p>
      )}
      <section className="property-section property-address">
        <h3>Address</h3>
        <div>
          <HostIcon host={value} size={25} />
          <input
            aria-label="IP or Hostname"
            disabled={readonly}
            placeholder="IP or Hostname"
            value={value.target}
            onChange={(e) => set('target', e.target.value)}
          />
        </div>
      </section>
      <section className="property-section">
        <h3>General</h3>
        <label className="form-field">
          Label
          <input
            disabled={readonly}
            value={value.name}
            placeholder="默认使用地址"
            maxLength={120}
            onChange={(e) => set('name', e.target.value)}
          />
        </label>
        <label className="form-field">
          Tags
          <input
            value={(value.tags ?? []).join(', ')}
            placeholder="逗号分隔标签"
            onChange={(e) => set('tags', e.target.value.split(/[,，]/))}
          />
        </label>
      </section>
      <section className="property-section">
        <h3>SSH & Credentials</h3>
        <label className="form-field">
          SSH Port
          <input
            disabled={readonly}
            inputMode="numeric"
            value={port}
            onChange={(e) => setPort(e.target.value)}
          />
        </label>
        <label className="form-field">
          Username
          <input
            disabled={readonly}
            value={value.username ?? ''}
            placeholder="SSH Config / Identity"
            onChange={(e) => set('username', e.target.value || null)}
          />
        </label>
        <p className="key-help">
          Password / Passphrase 在 SSH 终端中输入，不写入 Host 配置。
        </p>
        <button
          className="credential-add"
          disabled={readonly}
          onClick={() => setCredentials(!credentials)}
        >
          <Plus size={13} />
          SSH ID, Key
        </button>
        {credentials && (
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
        <details className="property-section property-advanced">
          <summary>Advanced</summary>
          <label className="form-field">
            Host Chaining · ProxyJump
            <input
              value={value.proxyJump ?? ''}
              placeholder="user@jump-host:22"
              onChange={(e) => set('proxyJump', e.target.value || null)}
            />
          </label>
          <label className="form-field">
            IdentityFile path
            <input
              value={value.identityFile ?? ''}
              placeholder="可选 · 本机私钥路径"
              onChange={(e) =>
                setValue((v) => ({
                  ...v,
                  identityFile: e.target.value || null,
                  identityId: null,
                }))
              }
            />
          </label>
        </details>
      )}
      {error && (
        <div role="alert" className="inline-error">
          {error}
        </div>
      )}
    </PropertyPanel>
  );
}
