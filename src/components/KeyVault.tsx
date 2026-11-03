import { useTerminalStatus } from '../lib/terminal-runtime';
import { useEffect, useRef, useState } from 'react';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import {
  KeyRound,
  UserRound,
  Plus,
  ChevronDown,
  FileKey,
  Copy,
  Grid2X2,
  List,
  Search,
  MoreHorizontal,
} from 'lucide-react';
import {
  backend,
  desktop,
  type PublicKey,
  type Identity,
  type HostInventory,
  type TerminalRequest,
} from '../lib/backend';
import { PropertyPanel, useDiscardGuard } from './PropertyPanel';
import { Button } from './ui/button';
import { Select } from './ui/Select';
import { AnchoredPopover } from './ui/AnchoredPopover';
export type KeyMode =
  'generate' | 'import' | 'identity' | 'view' | 'editIdentity';
export function KeyVault({
  inventory,
  onLaunch,
  embedded = false,
  visible = true,
  initialMode = 'import',
  onBack,
  onPick,
  onIdentity,
  onReturn,
  onDirty,
}: {
  inventory?: HostInventory;
  onLaunch: (r: TerminalRequest, title: string) => string | void;
  onReturn?: () => void;
  onDirty?: (dirty: boolean) => void;
  embedded?: boolean;
  visible?: boolean;
  initialMode?: KeyMode;
  onBack?: () => void;
  onPick?: (k: PublicKey) => void;
  onIdentity?: (i: Identity) => void;
}) {
  const [keys, setKeys] = useState<PublicKey[]>([]),
    [identities, setIdentities] = useState<Identity[]>([]),
    [mode, setMode] = useState<KeyMode | null>(embedded ? initialMode : null),
    [selected, setSelected] = useState<PublicKey | null>(null),
    [identity, setIdentity] = useState<Identity>({
      id: '',
      name: '',
      username: '',
      identityFile: null,
    }),
    [label, setLabel] = useState(''),
    [path, setPath] = useState(''),
    [algorithm, setAlgorithm] = useState('ed25519'),
    [managed, setManaged] = useState(false),
    [ack, setAck] = useState(false),
    [query, setQuery] = useState(''),
    [view, setView] = useState<'grid' | 'list'>('grid'),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [uploadHost, setUploadHost] = useState(''),
    [baseline, setBaseline] = useState('');
  const [protectedKey, setProtectedKey] = useState(true);
  const [pending, setPending] = useState<{ id: string; name: string } | null>(
    null,
  );
  const session = useTerminalStatus((s) =>
    pending ? s.sessions[pending.id] : undefined,
  );
  const drop = useRef<HTMLDivElement>(null);
  const snapshot = JSON.stringify({
    label,
    path,
    algorithm,
    protectedKey,
    managed,
    ack,
    identity,
  });
  const dirty = !!mode && baseline !== snapshot;
  const guard = useDiscardGuard(dirty);
  useEffect(() => onDirty?.(dirty), [dirty]);
  useEffect(() => {
    if (!pending || !session || !['closed', 'error'].includes(session.status))
      return;
    if (session.status === 'closed' && session.code === 0) {
      void backend
        .keys()
        .then((values) => {
          const key = values.find((k) => k.name === pending.name);
          if (!key) throw Error('生成完成但未找到公钥，请刷新');
          return backend.registerPrivateKey(key.privatePath, key.name, false);
        })
        .then(async (key) => {
          await load();
          if (onPick) onPick(key);
          else begin('view', key);
          onReturn?.();
        })
        .catch(() => {
          setError('密钥生成后登记失败，请从 Key Vault 刷新或重新导入。');
          onReturn?.();
        })
        .finally(() => setPending(null));
    } else {
      setError('密钥生成未完成。可在终端查看结果，不会覆盖已有文件。');
      setPending(null);
      onReturn?.();
    }
  }, [pending?.id, session?.status]);
  const load = async () => {
    try {
      const [k, i] = await Promise.all([backend.keys(), backend.identities()]);
      setKeys(k);
      setIdentities(i);
    } catch {
      setError('无法读取本机 Key Vault');
    }
  };
  useEffect(() => {
    if (desktop && visible) void load();
  }, [visible]);
  const begin = (next: KeyMode, key?: PublicKey, id?: Identity) => {
    const value = id ?? { id: '', name: '', username: '', identityFile: null };
    setPending(null);
    setMode(next);
    setSelected(key ?? null);
    setLabel(key?.name ?? '');
    setPath(key?.privatePath ?? '');
    setIdentity(value);
    setAlgorithm('ed25519');
    setProtectedKey(true);
    setManaged(false);
    setAck(false);
    setError('');
    setBaseline(
      JSON.stringify({
        label: key?.name ?? '',
        path: key?.privatePath ?? '',
        algorithm: 'ed25519',
        protectedKey: true,
        managed: false,
        ack: false,
        identity: value,
      }),
    );
  };
  useEffect(() => {
    if (embedded) begin(initialMode);
  }, []);
  useEffect(() => {
    if (!desktop || !visible || mode !== 'import') return;
    let stop: (() => void) | undefined,
      cancelled = false;
    void getCurrentWebviewWindow()
      .onDragDropEvent((e) => {
        if (e.payload.type !== 'drop' || e.payload.paths.length !== 1) return;
        const rect = drop.current?.getBoundingClientRect();
        const p = e.payload.position.toLogical(window.devicePixelRatio);
        if (
          rect &&
          p.x >= rect.left &&
          p.x <= rect.right &&
          p.y >= rect.top &&
          p.y <= rect.bottom
        ) {
          const file = e.payload.paths[0];
          setPath(file);
          if (!label) setLabel(file.split(/[\\/]/).at(-1) ?? 'Key');
        }
      })
      .then((fn) => {
        if (cancelled) fn();
        else stop = fn;
      })
      .catch(() => setError('拖拽不可用，请使用文件选择或本机路径'));
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [mode, label, visible]);
  const close = () =>
    guard.request(() => {
      setPending(null);
      if (embedded) onBack?.();
      else setMode(null);
    });
  const save = async () => {
    setError('');
    setBusy(true);
    try {
      if (mode === 'generate' && protectedKey) {
        if (!/^[a-zA-Z0-9_-]{1,64}$/.test(label.trim()))
          throw Error('密钥文件名仅支持 1–64 位字母、数字、下划线和连字符');
        const id = onLaunch(
          {
            type: 'keygen',
            name: label.trim(),
            algorithm: algorithm as 'ed25519' | 'rsa',
          },
          'Generate SSH Key',
        );
        if (typeof id !== 'string') throw Error('无法创建密钥生成终端');
        setPending({ id, name: label.trim() });
        return;
      }

      if (mode === 'identity' || mode === 'editIdentity') {
        const value = await backend.saveIdentity(identity);
        await load();
        setBaseline(snapshot);
        if (onIdentity) onIdentity(value);
        else {
          begin('editIdentity', undefined, value);
        }
      } else {
        const key =
          mode === 'generate'
            ? await backend.createVaultKey(label.trim(), algorithm)
            : await backend.registerPrivateKey(
                path,
                label.trim(),
                mode === 'import' && managed,
              );
        await load();
        setBaseline(snapshot);
        if (onPick) onPick(key);
        else begin('view', key);
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  const isIdentity = mode === 'identity' || mode === 'editIdentity';
  const panel = mode && (
    <PropertyPanel
      title={
        isIdentity
          ? identity.id
            ? 'Identity'
            : 'New Identity'
          : mode === 'view'
            ? (selected?.name ?? 'Key')
            : mode === 'generate'
              ? 'New Key'
              : 'Import Key'
      }
      source={
        mode === 'view'
          ? selected?.source === 'managed'
            ? 'Local · 托管文件（本机权限保护）'
            : 'Local · 本地文件引用'
          : 'Local Vault'
      }
      onClose={() => {
        if (!busy) close();
      }}
      actions={
        <AnchoredPopover label="密钥操作" icon={<MoreHorizontal size={16} />}>
          <p className="key-help">
            私钥不通过此面板读取或复制。当前仅本地保存，未启用云同步。
          </p>
          {selected && (
            <button
              className="key-menu-action"
              onClick={() =>
                void navigator.clipboard
                  .writeText(selected.fingerprint)
                  .catch(() => setError('复制失败'))
              }
            >
              Copy fingerprint
            </button>
          )}
        </AnchoredPopover>
      }
      footer={
        <>
          <Button variant="outline" onClick={close} disabled={busy}>
            返回
          </Button>
          <Button
            onClick={() => void save()}
            disabled={
              busy ||
              !!pending ||
              (!isIdentity && !label.trim()) ||
              (mode === 'import' && !path.trim()) ||
              (mode === 'generate' && !protectedKey && !ack) ||
              (isIdentity &&
                (!identity.name.trim() || !identity.username.trim()))
            }
          >
            {busy || pending
              ? '处理中…'
              : mode === 'generate'
                ? 'Generate'
                : mode === 'import'
                  ? 'Import'
                  : onPick
                    ? '保存并使用'
                    : 'Save'}
          </Button>
        </>
      }
    >
      {isIdentity ? (
        <section className="property-section">
          <h3>Identity</h3>
          <label className="form-field">
            Label
            <input
              value={identity.name}
              onChange={(e) =>
                setIdentity({ ...identity, name: e.target.value })
              }
            />
          </label>
          <label className="form-field">
            Username
            <input
              value={identity.username}
              onChange={(e) =>
                setIdentity({ ...identity, username: e.target.value })
              }
            />
          </label>
          <label className="form-field">
            SSH Key
            <Select
              label="Identity SSH Key"
              value={identity.identityFile ?? ''}
              onChange={(identityFile) =>
                setIdentity({ ...identity, identityFile: identityFile || null })
              }
              options={[
                { value: '', label: 'SSH Agent / Config' },
                ...keys.map((k) => ({ value: k.privatePath, label: k.name })),
              ]}
            />
          </label>
          <p className="key-help">
            Identity 只保存用户名和密钥引用，可被多个 Host 复用。
          </p>
        </section>
      ) : (
        <>
          <section className="property-section">
            <h3>General</h3>
            <label className="form-field">
              Label
              <input
                value={label}
                maxLength={120}
                onChange={(e) => setLabel(e.target.value)}
              />
            </label>
            {mode === 'generate' && (
              <>
                <label className="form-field">
                  Algorithm
                  <Select
                    label="密钥算法"
                    value={algorithm}
                    onChange={setAlgorithm}
                    options={[
                      { value: 'ed25519', label: 'Ed25519 · 推荐' },
                      { value: 'rsa', label: 'RSA · 3072 bit' },
                    ]}
                  />
                </label>
                <label className="credential-checkbox">
                  <input
                    type="checkbox"
                    checked={protectedKey}
                    onChange={(e) => setProtectedKey(e.target.checked)}
                  />
                  设置 Passphrase（推荐）
                </label>
                {!protectedKey && (
                  <label className="credential-checkbox">
                    <input
                      type="checkbox"
                      checked={ack}
                      onChange={(e) => setAck(e.target.checked)}
                    />
                    确认生成无口令密钥，仅保存在本机受保护目录
                  </label>
                )}
                <p className="key-help">
                  Passphrase 通过本机 OpenSSH
                  终端提示输入，不进入表单状态、进程参数或日志。完成后自动返回此面板。
                </p>
              </>
            )}
          </section>
          {mode === 'import' && (
            <section className="property-section">
              <h3>Import</h3>
              <label className="form-field">
                Private key file
                <input
                  value={path}
                  onChange={(e) => setPath(e.target.value)}
                  placeholder="本机 IdentityFile 路径"
                />
              </label>
              <div ref={drop} className="key-drop-zone">
                <FileKey size={28} />
                <p>Drag and drop a private key file to import</p>
                <Button
                  variant="outline"
                  onClick={() =>
                    void backend
                      .pickPrivateKey()
                      .then((file) => {
                        if (file) {
                          setPath(file);
                          if (!label)
                            setLabel(file.split(/[\\/]/).at(-1) ?? 'Key');
                        }
                      })
                      .catch(() => setError('无法打开文件选择器，请粘贴路径'))
                  }
                >
                  Import from key file
                </Button>
              </div>
              <label className="credential-checkbox">
                <input
                  type="checkbox"
                  checked={managed}
                  onChange={(e) => setManaged(e.target.checked)}
                />
                复制到 Rovide 本机托管目录
              </label>
              <p className="key-help">
                默认只登记引用，不移动或修改源文件。托管副本保留原有加密状态；本轮不上传云端。
              </p>
            </section>
          )}
          {mode === 'view' && selected && (
            <>
              <section className="property-section">
                <h3>Private Key</h3>
                <div className="private-key-placeholder">
                  ••••••••••••••••<small>已保存的私钥不会载入前端</small>
                </div>
                <label className="form-field">
                  IdentityFile
                  <input readOnly value={path} />
                </label>
                {selected.encrypted && (
                  <p className="key-help">
                    此密钥已加密。连接时在 SSH 终端输入 Passphrase，Rovide
                    不保存口令。
                  </p>
                )}
              </section>
              <section className="property-section">
                <h3>
                  Public Key
                  <button
                    className="icon-button"
                    aria-label="复制公钥"
                    onClick={() =>
                      void navigator.clipboard
                        .writeText(selected.publicKey)
                        .catch(() => setError('复制失败'))
                    }
                  >
                    <Copy size={14} />
                  </button>
                </h3>
                <textarea readOnly value={selected.publicKey} rows={5} />
                <code className="key-fingerprint">{selected.fingerprint}</code>
              </section>
              {!embedded && (
                <section className="property-section">
                  <h3>Install public key</h3>
                  <Select
                    label="安装公钥的主机"
                    value={uploadHost}
                    onChange={setUploadHost}
                    options={[
                      { value: '', label: '选择主机' },
                      ...(inventory?.hosts ?? []).map((h) => ({
                        value: h.id,
                        label: h.name,
                      })),
                    ]}
                  />
                  <Button
                    variant="outline"
                    disabled={!uploadHost}
                    onClick={() =>
                      onLaunch(
                        {
                          type: 'upload',
                          hostId: uploadHost,
                          privatePath: selected.privatePath,
                        },
                        '安装公钥',
                      )
                    }
                  >
                    上传公钥到主机
                  </Button>
                </section>
              )}
            </>
          )}
        </>
      )}
      {pending && (
        <p className="key-help">
          正在终端等待密钥生成完成。关闭面板不会结束已启动的终端。
        </p>
      )}
      {error && (
        <div className="inline-error" role="alert">
          {error}
        </div>
      )}
    </PropertyPanel>
  );
  return (
    <div className={embedded ? 'embedded-key-vault' : 'key-vault-layout'}>
      {!embedded && (
        <main className="key-vault-main">
          <div className="library-toolbar">
            <label className="library-search">
              <Search size={15} />
              <input
                aria-label="搜索密钥或身份"
                placeholder="Search Keys & Identities"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <div className="view-switch">
              <button aria-label="密钥网格" onClick={() => setView('grid')}>
                <Grid2X2 size={15} />
              </button>
              <button aria-label="密钥列表" onClick={() => setView('list')}>
                <List size={15} />
              </button>
            </div>
            <AnchoredPopover
              label="New Key"
              icon={
                <>
                  <Plus size={14} />
                  <span>New Key</span>
                  <ChevronDown size={12} />
                </>
              }
            >
              <div className="vault-dropdown-navigation">
                {[
                  ['generate', 'Generate Key'],
                  ['identity', 'New Identity'],
                  ['import', 'Import Key'],
                ].map(([type, text]) => (
                  <button
                    key={type}
                    data-dismiss-popover
                    onClick={() => guard.request(() => begin(type as KeyMode))}
                  >
                    {text}
                  </button>
                ))}
              </div>
            </AnchoredPopover>
          </div>
          <h3 className="key-section-title">Keys</h3>
          <div
            className={`key-vault-grid ${view === 'list' ? 'key-vault-list' : ''}`}
          >
            {keys
              .filter((k) =>
                (k.name + ' ' + k.algorithm)
                  .toLowerCase()
                  .includes(query.toLowerCase()),
              )
              .map((k) => (
                <button
                  key={k.privatePath}
                  className={
                    selected?.privatePath === k.privatePath && mode === 'view'
                      ? 'selected'
                      : ''
                  }
                  onClick={() => guard.request(() => begin('view', k))}
                >
                  <KeyRound size={22} />
                  <span>
                    <strong>{k.name}</strong>
                    <small>
                      {k.algorithm || k.publicKey.split(' ')[0]} ·{' '}
                      {k.source === 'managed'
                        ? 'Rovide Local'
                        : k.source === 'system'
                          ? 'SSH Config'
                          : 'Local reference'}
                    </small>
                  </span>
                </button>
              ))}
          </div>
          {!keys.length && (
            <p className="empty-caption">
              还没有密钥，选择 New Key 生成或导入。
            </p>
          )}
          <h3 className="key-section-title">Identities</h3>
          <div className="key-vault-grid">
            {identities
              .filter((i) =>
                (i.name + ' ' + i.username)
                  .toLowerCase()
                  .includes(query.toLowerCase()),
              )
              .map((i) => (
                <button
                  key={i.id}
                  className={
                    identity.id === i.id && isIdentity ? 'selected' : ''
                  }
                  onClick={() =>
                    guard.request(() => begin('editIdentity', undefined, i))
                  }
                >
                  <UserRound size={22} />
                  <span>
                    <strong>{i.name}</strong>
                    <small>
                      {i.username} ·{' '}
                      {i.identityFile ? 'SSH Key' : 'SSH Agent / Config'}
                    </small>
                  </span>
                </button>
              ))}
          </div>
          {!identities.length && (
            <p className="empty-caption">还没有 SSH Identity</p>
          )}
          {error && !mode && <div className="inline-error">{error}</div>}
        </main>
      )}
      {panel}
      {guard.confirmation}
    </div>
  );
}
