import { Routes } from './Routes';
import type { HostAction } from './TerminalLauncher';
import { matchesHost } from '../lib/quick-connect';
import { t, ui } from '../lib/i18n';
import { useVaultTabs, panels, boardName } from '../lib/vault-tabs';
import { useDockStore } from '../lib/dock-store';
import { groups } from '../lib/dock';
import { VaultToolbar, VaultViewSwitch } from './VaultToolbar';
import { HostOptionsPage } from './HostOptionsPage';
import { useEffect, useState, useRef } from 'react';
import {
  Tags,
  Folder,
  RefreshCw,
  SquareTerminal,
  Plus,
  UserRound,
  LockKeyhole,
  Tag,
  TextCursorInput,
  Network,
  Server,
  ChevronRight,
  Globe,
  Radio,
  Cloud,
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
  actionRef: React.RefObject<((action: HostAction) => void) | null>;
  onGroup: (group: string) => void;
  section: 'hosts' | 'keys';
  visible?: boolean;
  inventory?: HostInventory;
  error: string;
  refresh: () => Promise<void>;
  onLaunch: (r: TerminalRequest, title: string, host?: Host) => string | void;
  onReturn?: (section?: 'hosts' | 'keys') => void;
  groupFilter?: string;
  onSync: () => void;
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
  actionRef,
  onGroup,
  onSync,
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
  const [persistentHost, setPersistentHost] = useState<Host>();
  const [taskDir, setTaskDir] = useState('');
  const [sessionName, setSessionName] = useState('rovide');
  const [persistentName, setPersistentName] = useState<string>();
  const [username, setUsername] = useState('');
  const [usernameBusy, setUsernameBusy] = useState(false);
  const [usernameError, setUsernameError] = useState('');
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
      matchesHost(h, query),
  );
  const hostGroups = Array.from(
    new Set(hosts.map((h) => h.group).filter(Boolean)),
  ).sort();
  const open = (host: Host) =>
    guard.request(() => {
      setDirty(false);
      setEditorRevision((v) => v + 1);
      setDraftId(host.id.startsWith('draft:') ? host.id : undefined);
      const next = { ...host, id: host.id.startsWith('draft:') ? '' : host.id };
      setEditing(next);
      setPreview(next);
    });
  useEffect(() => {
    if (groupFilter && !hostGroups.includes(groupFilter)) onGroup('');
  }, [groupFilter, hosts]);
  const launchHost = (h: Host, name?: string) => {
    onLaunch(
      {
        type: 'ssh',
        hostId: h.id,
        persistentSession: name,
        directory: name && taskDir ? taskDir : undefined,
      },
      name ? h.name + ' · ' + name : h.name,
      h,
    );
  };
  const connectHost = (h: Host, session?: string) => {
    if (h.id.startsWith('draft:') && !h.target) {
      open(h);
      return;
    }
    if (h.source === 'app' && !h.username && !h.identityId) {
      setPersistentName(session);
      setUsernameHost(h);
      setUsername('');
      setUsernameError('');
      return;
    }
    if (h.id.startsWith('draft:')) {
      open(h);
      return;
    }
    launchHost(h, session);
  };
  useEffect(() => {
    const edit = (e: Event) => {
      const h = hosts.find((h) => h.id === (e as CustomEvent).detail);
      if (h) open(h);
    };
    window.addEventListener('rovide:edit-host', edit);
    return () => window.removeEventListener('rovide:edit-host', edit);
  });
  useEffect(() => {
    actionRef.current = (action) => {
      if (action.type === 'add') {
        setQuery('');
        setTags([]);
        open({
          ...blank,
          ...action.endpoint,
          name: action.endpoint?.target ?? '',
        });
      } else if (action.type === 'tmux') {
        setPersistentHost(action.host);
        setSessionName('rovide');
        setTaskDir('');
      } else connectHost(action.host);
    };
    return () => {
      actionRef.current = null;
    };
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
        <div className="host-heading">
          <h1>
            {ui('Hosts', '主机')}
            <small>{hosts.length}</small>
          </h1>
          <button
            disabled={!desktop || hosts.length === 0}
            onClick={() => {
              setPersistentHost(filtered[0] ?? hosts[0]);
              setSessionName('rovide');
              setTaskDir('');
            }}
          >
            <Radio size={16} />
            {ui('Persistent session', '持久会话')}
          </button>
        </div>
        {hostGroups.length > 0 && (
          <div className="host-filters">
            {['', ...hostGroups].map((g) => (
              <button
                key={g}
                aria-pressed={g === (groupFilter ?? '')}
                onClick={() => onGroup(g)}
              >
                {g || ui('All', '全部')}
                <span>
                  {g ? hosts.filter((h) => h.group === g).length : hosts.length}
                </span>
              </button>
            ))}
          </div>
        )}
        <VaultToolbar
          onEnter={() => {
            if (filtered.length) connectHost(filtered[0]);
          }}
          query={query}
          onQuery={setQuery}
          placeholder={ui('Search hosts', '搜索主机')}
          actions={
            <>
              <AnchoredPopover
                label={t('筛选标签')}
                icon={<Tags size={16} />}
                active={!!tags.length}
              >
                <div className="tag-filter-heading">
                  <strong>{t('标签')}</strong>
                  {!!tags.length && (
                    <button onClick={() => setTags([])}>{t('清除')}</button>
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
                    <strong>{ui('Add tags', '添加标签')}</strong>
                    <p>
                      Tags help you filter your hosts.
                      <br />
                      You can add a tag when editing a host.
                    </p>
                  </div>
                )}
              </AnchoredPopover>
              <VaultViewSwitch
                view={preferences.hostView}
                onChange={(hostView) => preferences.set({ hostView })}
                gridLabel={t('网格展示')}
                listLabel={t('列表展示')}
              />
              <button
                className="icon-button"
                aria-label={t('刷新主机')}
                title={t('刷新主机')}
                disabled={!desktop}
                onClick={() => void refresh()}
              >
                <RefreshCw size={15} />
              </button>
              <button
                className="icon-button"
                aria-label={t('打开本地终端')}
                title={t('打开本地终端')}
                disabled={!desktop}
                onClick={() => onLaunch({ type: 'local' }, 'Local Terminal')}
              >
                <SquareTerminal size={16} />
              </button>
              <Button
                size="sm"

                onClick={() => open({ ...blank, group: groupFilter ?? '' })}
              >
                <Plus size={14} />
                {ui('New Host', '新建主机')}
              </Button>
            </>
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
              title={
                preview?.name || preview?.target || ui('New Host', '新建主机')
              }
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
              onPersistent={() => {
                setPersistentHost(h);
                setSessionName('rovide');
                setTaskDir('');
              }}
              icon={<HostIcon host={h} size={26} />}
              detail={
                <>
                  <HostSummary host={h} />
                  {h.group || h.tags?.length ? (
                    <small className="host-meta">
                      {[h.group, ...(h.tags ?? [])].filter(Boolean).join(' · ')}
                    </small>
                  ) : null}
                </>
              }
              selected={editing?.id === h.id}
              onOpen={() => connectHost(h)}
              onEdit={() => open(h)}
              onSelect={
                editing
                  ? () => {
                      if (editing.id !== h.id) open(h);
                    }
                  : () => connectHost(h)
              }
              actions={[
                ...(boards.length
                  ? [
                      {
                        label: ui('Add to Board', '添加到分屏'),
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
                  label: ui('Quick Connect', '快速连接'),
                  action: () => connectHost(h),
                },
                {
                  label: ui('Persistent session', '持久会话'),
                  action: () => {
                    setPersistentHost(h);
                    setSessionName('rovide');
                    setTaskDir('');
                  },
                },
                {
                  label: ui('Edit host details', '编辑主机详情'),
                  action: () => open(h),
                },
                {
                  label: ui('Remove', '移除'),
                  action: () => guard.request(() => setRemove(h)),
                  disabled: h.source === 'system',
                  danger: true,
                },
              ]}
            />
          ))}
        </div>
        {!hosts.length && !editing && !draftCards.length ? (
          <div className="hosts-empty">
            <span className="hosts-mark">
              <Server size={25} />
            </span>
            <h2>{ui('Connect your first host', '连接第一台主机')}</h2>
            <p>
              {ui(
                'Add an SSH address or sync an existing vault from Nutstore.',
                '添加 SSH 地址，或从坚果云同步已有资料库。',
              )}
            </p>
            <div className="hosts-actions">
              <Button onClick={() => open({ ...blank })}>
                <Plus size={16} />
                {ui('Add SSH host', '添加 SSH 主机')}
              </Button>
              <Button variant="outline" onClick={onSync}>
                <Cloud size={16} />
                {ui('Sync from Nutstore', '从坚果云同步')}
              </Button>
            </div>
          </div>
        ) : (
          !filtered.length &&
          !editing && (
            <p className="quiet-empty">
              {query ? t('没有匹配的主机') : t('暂无主机')}
            </p>
          )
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
            if (groupFilter && host.group !== groupFilter) onGroup('');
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
        title={ui('Persistent session', '持久会话')}
        open={!!persistentHost}
        onClose={() => setPersistentHost(undefined)}
        description={ui(
          'Requires tmux on the server. Use the same host, user and name on either device to reattach.',
          '服务器需安装 tmux。在任一设备使用相同主机、用户和会话名，即可接回任务。',
        )}
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (
              !persistentHost ||
              !/^[a-zA-Z0-9_][a-zA-Z0-9_-]{0,47}$/.test(sessionName)
            )
              return;
            connectHost(persistentHost, sessionName);
            setPersistentHost(undefined);
          }}
        >
          <label className="form-field">
            {ui('Host', '主机')}
            <select
              value={persistentHost?.id ?? ''}
              onChange={(event) =>
                setPersistentHost(
                  hosts.find((h) => h.id === event.target.value),
                )
              }
            >
              {hosts.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name} · {h.target}
                </option>
              ))}
            </select>
          </label>
          <label className="form-field">
            {ui('Session name', '会话名')}
            <input
              required
              maxLength={48}
              autoFocus
              value={sessionName}
              onChange={(e) => setSessionName(e.target.value)}
            />
          </label>
          <label className="form-field">
            启动目录（新建时）
            <input
              value={taskDir}
              placeholder={
                persistentHost?.workspace?.directory || '主目录 · 可填绝对路径'
              }
              pattern="/.*"
              onChange={(e) => setTaskDir(e.target.value)}
            />
          </label>
          <div className="dialog-actions">
            <Button
              type="submit"
              disabled={!/^[a-zA-Z0-9_][a-zA-Z0-9_-]{0,47}$/.test(sessionName)}
            >
              {ui('Create or attach', '新建或接回')}
            </Button>
          </div>
        </form>
      </Modal>
      <Modal
        title={t('放弃编辑？')}
        description={t('尚未填写主机名称或地址。')}
        open={emptyDiscard}
        onClose={() => setEmptyDiscard(false)}
      >
        <div className="dialog-actions">
          <Button variant="outline" onClick={() => setEmptyDiscard(false)}>
            {t('返回')}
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
        title={ui('SSH username', 'SSH 用户名')}
        description={ui(
          'Enter the account to use for this connection.',
          '请输入此次连接使用的用户名。',
        )}
        className="ssh-username-dialog"
        open={!!usernameHost}
        onClose={() => {
          if (!usernameBusy) setUsernameHost(null);
        }}
      >
        {usernameHost && (
          <div className="ssh-username-host">
            <HostIcon host={usernameHost} size={28} />
            <div>
              <strong>{usernameHost.name || usernameHost.target}</strong>
              <small>{usernameHost.target}</small>
            </div>
          </div>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!usernameHost || !username.trim() || usernameBusy) return;
            setUsernameBusy(true);
            setUsernameError('');
            void backend
              .saveHost({
                ...usernameHost,
                id: usernameHost.id.startsWith('draft:') ? '' : usernameHost.id,
                name: usernameHost.name || usernameHost.target,
                username: username.trim(),
              })
              .then(async (h) => {
                if (usernameHost.id.startsWith('draft:'))
                  useVaultData.setState((s) => ({
                    hostDrafts: s.hostDrafts.filter(
                      (host) => host.id !== usernameHost.id,
                    ),
                  }));
                await refresh();
                setUsernameHost(null);
                launchHost(h, persistentName);
              })
              .catch((error) => setUsernameError(String(error)))
              .finally(() => setUsernameBusy(false));
          }}
        >
          <label className="icon-field">
            <UserRound size={16} />
            <input
              autoFocus
              autoComplete="username"
              disabled={usernameBusy}
              aria-label={ui('SSH Username', 'SSH 用户名')}
              placeholder={ui('Username', '用户名')}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </label>
          {usernameError && (
            <p className="inline-error" role="alert">
              {usernameError}
            </p>
          )}
          <div className="dialog-actions">
            <Button
              type="button"
              variant="outline"
              disabled={usernameBusy}
              onClick={() => setUsernameHost(null)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={!username.trim() || usernameBusy}>
              {usernameBusy ? 'Saving…' : 'Save and connect'}
            </Button>
          </div>
        </form>
      </Modal>
      {guard.confirmation}
      <Modal
        title={t('删除主机？')}
        description={t(
          '仅移除 Rovide 主机记录，不会删除 Identity、SSH Key 或真实文件。',
        )}
        open={!!remove}
        onClose={() => setRemove(null)}
      >
        <div className="dialog-actions">
          <Button variant="outline" onClick={() => setRemove(null)}>
            {t('取消')}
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
            {t('删除')}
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
        .catch(() => setError(t('无法读取本机凭据')));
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
      setError(t('请输入主机地址'));
      return;
    }
    if (!/^\d+$/.test(port) || +port < 1 || +port > 65535) {
      setError(t('端口范围：1–65535'));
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
      setError(t('请输入地址以保存凭据'));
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
      title={
        host.id ? ui('Host Properties', '主机属性') : ui('New Host', '新建主机')
      }
      source={
        readonly
          ? `Local SSH Config · ${inventory?.systemConfigPath ?? ''}`
          : 'Rovide Vault'
      }
      onClose={() => {
        if (!busy) onClose();
      }}
      save={
        readonly
          ? undefined
          : {
              label: ui('Save Host', '保存主机'),
              disabled: busy || !value.target.trim(),
              action: () => void save(false),
            }
      }
      footer={
        <Button
          className="host-connect-button"
          disabled={busy || !value.target.trim()}
          onClick={() => void save(true)}
        >
          {readonly
            ? ui('Connect', '连接')
            : ui('Save & connect', '保存并连接')}
        </Button>
      }
    >
      {readonly && <p className="key-help">{t('SSH Config · 只读')}</p>}
      {!readonly && (
        <Routes
          choices={(inventory?.hosts ?? []).filter((h) => h.id !== value.id)}
          host={{ ...value, port: Number(port) }}
          update={(patch) => {
            setValue((v) => ({ ...v, ...patch }));
            if (patch.port) setPort(String(patch.port));
          }}
        />
      )}
      <section className="property-section property-address">
        <h3>{ui('Address', '地址')}</h3>
        <div>
          <HostIcon host={value} size={25} />
          <input
            aria-label={ui('IP or Hostname', 'IP 或主机名')}
            readOnly={readonly}
            placeholder={ui('IP or Hostname', 'IP 或主机名')}
            value={
              readonly ? (resolved?.hostname ?? value.target) : value.target
            }
            onChange={(e) => set('target', e.target.value)}
          />
        </div>
      </section>
      <section className="property-section">
        <h3>{ui('General', '常规')}</h3>
        <label className="icon-field">
          <TextCursorInput size={16} />
          <input
            aria-label={ui('Label', '名称')}
            disabled={readonly}
            value={value.name}
            placeholder={ui('Label', '名称')}
            maxLength={120}
            onChange={(e) => set('name', e.target.value)}
          />
        </label>
        <label className="icon-field">
          <Folder size={16} />
          <input
            aria-label={ui('Group', '分组')}
            placeholder={ui('Group', '分组')}
            disabled={readonly}
            maxLength={120}
            value={value.group}
            onChange={(e) => set('group', e.target.value)}
          />
        </label>
        <label className="icon-field">
          <Tag size={16} />
          <input
            aria-label={ui('Tags', '标签')}
            disabled={readonly}
            value={(value.tags ?? []).join(', ')}
            placeholder={ui('Tags', '标签')}
            onChange={(e) => set('tags', e.target.value.split(/[,，]/))}
          />
        </label>
      </section>
      <section className="property-section">
        <h3>{ui('SSH & Credentials', 'SSH 与凭据')}</h3>
        <label className="host-port-line">
          <span>{ui('SSH port', 'SSH 端口')}</span>
          <input
            aria-label={ui('SSH Port', 'SSH 端口')}
            disabled={readonly}
            inputMode="numeric"
            value={readonly ? (resolved?.port ?? port) : port}
            placeholder="22"
            onChange={(e) => setPort(e.target.value)}
          />
        </label>
        <label className="icon-field">
          <UserRound size={16} />
          <input
            aria-label={ui('Username', '用户名')}
            disabled={readonly}
            value={
              readonly
                ? (resolved?.username ?? value.username ?? '')
                : (value.username ?? '')
            }
            placeholder={ui('Username', '用户名')}
            onChange={(e) => set('username', e.target.value || null)}
          />
        </label>
        {!readonly && (
          <label className="icon-field">
            <LockKeyhole size={16} />
            <input
              aria-label={ui('Password', '密码')}
              type="password"
              autoComplete="new-password"
              value={password}
              placeholder={ui('Password', '密码')}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
        )}
        {readonly && (
          <label className="form-field">
            SSH Key files
            <textarea
              aria-label={ui('SSH Key files', 'SSH 密钥文件')}
              rows={4}
              readOnly
              value={resolved?.identityFiles.join('\n') ?? ''}
              placeholder={t('读取中…')}
            />
          </label>
        )}
        {!readonly && (
          <button
            className="credential-add"
            onClick={() => setCredentials(!credentials)}
          >
            <Plus size={13} />
            {ui('Choose identity or key', '选择身份或密钥')}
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
              <button onClick={() => setNested('import')}>
                {ui('Import Key', '导入密钥')}
              </button>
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
            title={ui('Host Chaining', '跳板链')}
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
                : value.proxyJump || ui('Host Chaining', '跳板链')}
            </span>
            <ChevronRight size={14} />
          </button>
          <button
            className={
              'host-option-field ' +
              (value.proxy || value.proxyCommand ? 'configured' : '')
            }
            onClick={() => setSubpage('proxy')}
            title={ui('Proxy', '代理')}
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
                  : ui('Proxy', '代理')}
            </span>
            <ChevronRight size={14} />
          </button>
          <button
            className={
              'host-option-field ' + (value.environment ? 'configured' : '')
            }
            onClick={() => setSubpage('environment')}
            title={ui('Environment Variables', '环境变量')}
          >
            <TextCursorInput size={16} />
            <span>
              {value.environment
                ? value.environment.split('\n').filter(Boolean).join(' · ')
                : ui('Environment Variables', '环境变量')}
            </span>
            <ChevronRight size={14} />
          </button>
          <div className="host-option-field encoding-field">
            <Globe size={16} />
            <span>{ui('Character encoding', '字符编码')}</span>
            <small>UTF-8</small>
          </div>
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
