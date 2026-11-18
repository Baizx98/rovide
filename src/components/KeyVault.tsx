import { t, ui } from '../lib/i18n';
import { VaultToolbar } from './VaultToolbar';
import { KeyExportPanel } from './KeyExportPanel';
import { useTerminalStatus, type RuntimeStatus } from '../lib/terminal-runtime';
import { useEffect, useRef, useState } from 'react';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import {
  KeyRound,
  Check,
  LockKeyhole,
  TextCursorInput,
  UserRound,
  Plus,
  ChevronDown,
  FileKey,
  Copy,
  Grid2X2,
  List,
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
import { VaultCard } from './VaultCard';
import { Modal } from './Modal';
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
    [privateText, setPrivateText] = useState(''),
    [removing, setRemoving] = useState<PublicKey | null>(null),
    [ack, setAck] = useState(false),
    [query, setQuery] = useState(''),
    [view, setView] = useState<'grid' | 'list'>('grid'),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [baseline, setBaseline] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportResults, setExportResults] = useState<
    Record<string, RuntimeStatus>
  >({});
  const [exportJobs, setExportJobs] = useState<
    Record<string, Record<string, string>>
  >({});
  const [preview, setPreview] = useState<PublicKey | null>(null);
  useEffect(() => {
    setPreview(null);
    if (mode !== 'import' || (!path && !privateText.includes('-----END ')))
      return;
    let active = true;
    const timer = setTimeout(() => {
      void backend
        .previewKey(
          path || null,
          privateText ? privateText.trim() + '\n' : null,
        )
        .then((key) => {
          if (active) {
            setPreview(key);
            setError('');
          }
        })
        .catch((e) => {
          if (active) setError(String(e));
        });
    }, 500);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [mode, path, privateText]);
  const [identityPassword, setIdentityPassword] = useState('');
  const [loading, setLoading] = useState(desktop);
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
    privateText,
    ack,
    identity,
  });
  const dirty = !!mode && (baseline !== snapshot || !!identityPassword);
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
          if (!key) throw Error(t('生成完成但未找到公钥，请刷新'));
          return backend.registerPrivateKey(key.privatePath, key.name, true);
        })
        .then(async (key) => {
          await load();
          if (onPick) onPick(key);
          else begin('view', key);
          onReturn?.();
        })
        .catch(() => {
          setError(t('密钥生成后登记失败，请从 Key Vault 刷新或重新导入。'));
          onReturn?.();
        })
        .finally(() => setPending(null));
    } else {
      setError(t('密钥生成未完成。可在终端查看结果，不会覆盖已有文件。'));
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
      setError(t('无法读取本机 Key Vault'));
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    const synced = () => { void load(); };
    window.addEventListener('rovide:vault-synced', synced);
    return () => window.removeEventListener('rovide:vault-synced', synced);
  }, []);
  useEffect(() => {
    if (desktop && visible) void load();
  }, [visible]);
  const begin = (next: KeyMode, key?: PublicKey, id?: Identity) => {
    const value = id ?? { id: '', name: '', username: '', identityFile: null };
    setPending(null);
    setIdentityPassword('');
    setMode(next);
    setExporting(false);
    setSelected(key ?? null);
    setLabel(key?.name ?? '');
    setPath(key?.privatePath ?? '');
    setIdentity(value);
    setAlgorithm('ed25519');
    setProtectedKey(true);
    setPrivateText('');
    setAck(false);
    setError('');
    setBaseline(
      JSON.stringify({
        label: key?.name ?? '',
        path: key?.privatePath ?? '',
        algorithm: 'ed25519',
        protectedKey: true,
        privateText: '',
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
          setPrivateText('');
          if (!label) setLabel(file.split(/[\\/]/).at(-1) ?? 'Key');
        }
      })
      .then((fn) => {
        if (cancelled) fn();
        else stop = fn;
      })
      .catch(() => setError(t('拖拽不可用，请使用文件选择器')));
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [mode, label, visible]);
  const close = () =>
    guard.request(() => {
      setPending(null);
      setPrivateText('');
      setIdentityPassword('');
      if (embedded) onBack?.();
      else setMode(null);
    });
  const save = async () => {
    setError('');
    setBusy(true);
    try {
      if (mode === 'generate' && protectedKey) {
        if (!/^[a-zA-Z0-9_-]{1,64}$/.test(label.trim()))
          throw Error(t('密钥文件名仅支持 1–64 位字母、数字、下划线和连字符'));
        const id = onLaunch(
          {
            type: 'keygen',
            name: label.trim(),
            algorithm: algorithm as 'ed25519' | 'rsa',
          },
          'Generate SSH Key',
        );
        if (typeof id !== 'string') throw Error(t('无法创建密钥生成终端'));
        setPending({ id, name: label.trim() });
        return;
      }

      if (mode === 'identity' || mode === 'editIdentity') {
        const value = await backend.saveIdentity(identity, identityPassword);
        setIdentityPassword('');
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
            : mode === 'import' && privateText.trim()
              ? await backend.importKeyText(
                  privateText.trim() + '\n',
                  label.trim(),
                )
              : await backend.registerPrivateKey(path, label.trim(), true);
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
  const panel =
    mode &&
    (exporting && selected ? (
      <KeyExportPanel
        keyFile={selected}
        inventory={inventory}
        jobs={exportJobs[selected.privatePath] ?? {}}
        results={exportResults}
        onResults={(changes) => setExportResults((v) => ({ ...v, ...changes }))}
        onJobs={(jobs) =>
          setExportJobs((v) => ({ ...v, [selected.privatePath]: jobs }))
        }
        onLaunch={onLaunch}
        onReturn={onReturn}
        onBack={() => setExporting(false)}
      />
    ) : (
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
          selected?.source === 'system' ? t('Local SSH · 只读') : 'Rovide Vault'
        }
        onClose={() => {
          if (!busy) close();
        }}
        actions={
          <>
            {isIdentity &&
              identity.name.trim() &&
              identity.username.trim() &&
              dirty && (
                <button
                  className="icon-button"
                  aria-label={ui('Save Identity', '保存身份')}
                  title={ui('Save Identity', '保存身份')}
                  disabled={busy}
                  onClick={() => void save()}
                >
                  <Check size={18} />
                </button>
              )}
            {!isIdentity && (
              <AnchoredPopover
                label={t('密钥操作')}
                icon={<MoreHorizontal size={16} />}
              >
                <p className="key-help">
                  {t(
                    '已保存私钥不会载入前端。云同步默认纳入管理，WebDAV 待配置。',
                  )}
                </p>
                {selected && (
                  <button
                    className="key-menu-action"
                    onClick={() =>
                      void navigator.clipboard
                        .writeText(selected.fingerprint)
                        .catch(() => setError(t('复制失败')))
                    }
                  >
                    Copy fingerprint
                  </button>
                )}
              </AnchoredPopover>
            )}
          </>
        }
        footer={
          <>
            <Button variant="outline" onClick={close} disabled={busy}>
              {t('返回')}
            </Button>
            {!isIdentity && (
              <Button
                onClick={() => void save()}
                disabled={
                  busy ||
                  !!pending ||
                  (!isIdentity && !label.trim()) ||
                  (mode === 'import' && !path.trim() && !privateText.trim()) ||
                  (mode === 'view' && selected?.source === 'system') ||
                  (mode === 'generate' && !protectedKey && !ack) ||
                  (isIdentity &&
                    (!identity.name.trim() || !identity.username.trim()))
                }
              >
                {busy || pending
                  ? t('处理中…')
                  : mode === 'generate'
                    ? 'Generate'
                    : mode === 'import'
                      ? 'Import'
                      : onPick
                        ? t('保存并使用')
                        : 'Save'}
              </Button>
            )}
          </>
        }
      >
        {isIdentity ? (
          <section className="property-section">
            <h3>{ui('Identity', '身份')}</h3>
            <label className="icon-field">
              <TextCursorInput size={16} />
              <input
                aria-label={ui('Identity Label', '身份名称')}
                placeholder={ui('Label', '名称')}
                value={identity.name}
                onChange={(e) =>
                  setIdentity({ ...identity, name: e.target.value })
                }
              />
            </label>
            <label className="icon-field">
              <UserRound size={16} />
              <input
                aria-label={ui('Identity Username', '身份用户名')}
                placeholder={ui('Username', '用户名')}
                value={identity.username}
                onChange={(e) =>
                  setIdentity({ ...identity, username: e.target.value })
                }
              />
            </label>
            <label className="icon-field">
              <LockKeyhole size={16} />
              <input
                aria-label={ui('Identity Password', '身份密码')}
                placeholder={
                  identity.id
                    ? t('Password · 留空保留已保存密码')
                    : t('Password · 可选')
                }
                type="password"
                autoComplete="new-password"
                value={identityPassword}
                onChange={(e) => setIdentityPassword(e.target.value)}
              />
            </label>
            <label className="icon-field identity-key-select">
              <KeyRound size={16} />
              <Select
                label="Identity SSH Key"
                value={identity.identityFile ?? ''}
                onChange={(identityFile) =>
                  setIdentity({
                    ...identity,
                    identityFile: identityFile || null,
                  })
                }
                options={[
                  { value: '', label: 'SSH Agent / Config' },
                  ...keys.map((k) => ({ value: k.privatePath, label: k.name })),
                ]}
              />
            </label>
            <p className="key-help">
              {t(
                '用户名、受保护密码或托管密钥可被多个 Host 复用。已保存密码不会载入表单。',
              )}
            </p>
          </section>
        ) : (
          <>
            <section className="property-section">
              <h3>{ui('General', '常规')}</h3>
              <label className="form-field">
                Label
                <input
                  value={label}
                  disabled={mode === 'view' && selected?.source === 'system'}
                  maxLength={120}
                  onChange={(e) => setLabel(e.target.value)}
                />
              </label>
              {mode === 'generate' && (
                <>
                  <label className="form-field">
                    Algorithm
                    <Select
                      label={t('密钥算法')}
                      value={algorithm}
                      onChange={setAlgorithm}
                      options={[
                        { value: 'ed25519', label: t('Ed25519 · 推荐') },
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
                    {t('设置 Passphrase（推荐）')}
                  </label>
                  {!protectedKey && (
                    <label className="credential-checkbox">
                      <input
                        type="checkbox"
                        checked={ack}
                        onChange={(e) => setAck(e.target.checked)}
                      />
                      {t('确认生成无口令密钥，仅保存在本机受保护目录')}
                    </label>
                  )}
                  <p className="key-help">
                    {t(
                      'Passphrase 通过本机 OpenSSH 终端提示输入，不进入表单状态、进程参数或日志。完成后自动返回此面板。',
                    )}
                  </p>
                </>
              )}
            </section>
            {mode === 'import' && (
              <section className="property-section">
                <h3>{ui('Import', '导入')}</h3>
                <label className="form-field">
                  Private Key
                  <textarea
                    aria-label={ui('Private Key', '私钥')}
                    rows={6}
                    spellCheck={false}
                    autoComplete="off"
                    value={privateText}
                    placeholder={
                      path
                        ? t('已选择密钥文件 · 私钥不会读入此框')
                        : 'Paste an OpenSSH private key'
                    }
                    onChange={(e) => {
                      setPrivateText(e.target.value);
                      setPath('');
                    }}
                  />
                </label>
                <label className="form-field">
                  Public Key
                  <textarea
                    aria-label={ui('Import Public Key', '导入公钥')}
                    rows={3}
                    readOnly
                    value={preview?.publicKey ?? ''}
                    placeholder={t('从私钥解析公钥、算法及指纹')}
                  />
                </label>
                {preview && (
                  <code className="key-fingerprint">
                    {preview.algorithm} · {preview.fingerprint}
                  </code>
                )}
                <div ref={drop} className="key-drop-zone">
                  <FileKey size={28} />
                  <p>
                    {path
                      ? (path.split(/[\\/]/).at(-1) ?? 'Key selected')
                      : 'Drag and drop a private key file to import'}
                  </p>
                  <Button
                    variant="outline"
                    onClick={() =>
                      void backend
                        .pickPrivateKey()
                        .then((file) => {
                          if (file) {
                            setPath(file);
                            setPrivateText('');
                            if (!label)
                              setLabel(file.split(/[\\/]/).at(-1) ?? 'Key');
                          }
                        })
                        .catch(() =>
                          setError(t('无法打开文件选择器，请重试文件选择器')),
                        )
                    }
                  >
                    Import from key file
                  </Button>
                </div>
              </section>
            )}
            {mode === 'view' && selected && (
              <>
                <section className="property-section">
                  <h3>{ui('Private Key', '私钥')}</h3>
                  <div className="private-key-placeholder">
                    ••••••••••••••••
                    <small>{t('已保存的私钥不会载入前端')}</small>
                  </div>
                  {selected.encrypted && (
                    <p className="key-help">
                      {t(
                        '此密钥已加密。连接时在 SSH 终端输入 Passphrase，Rovide 不保存口令。',
                      )}
                    </p>
                  )}
                </section>
                <section className="property-section">
                  <h3>
                    Public Key
                    <button
                      className="icon-button"
                      aria-label={t('复制公钥')}
                      onClick={() =>
                        void navigator.clipboard
                          .writeText(selected.publicKey)
                          .catch(() => setError(t('复制失败')))
                      }
                    >
                      <Copy size={14} />
                    </button>
                  </h3>
                  <textarea readOnly value={selected.publicKey} rows={5} />
                  <code className="key-fingerprint">
                    {selected.fingerprint}
                  </code>
                </section>
                {!embedded && (
                  <section className="property-section key-export-section">
                    <Button
                      className="full-width-action"
                      variant="outline"
                      onClick={() => setExporting(true)}
                    >
                      Export to host
                    </Button>
                  </section>
                )}
              </>
            )}
          </>
        )}
        {pending && (
          <p className="key-help">
            {t('正在终端等待密钥生成完成。关闭面板不会结束已启动的终端。')}
          </p>
        )}
        {error && (
          <div className="inline-error" role="alert">
            {error}
          </div>
        )}
      </PropertyPanel>
    ));
  return (
    <div className={embedded ? 'embedded-key-vault' : 'key-vault-layout'}>
      {!embedded && (
        <main className="key-vault-main vault-library-page">
          <VaultToolbar
            query={query}
            onQuery={setQuery}
            placeholder={ui('Search keys & identities', '搜索密钥和身份')}
            actions={
              <>
                <div className="view-switch">
                  <button
                    aria-label={t('密钥网格')}
                    onClick={() => setView('grid')}
                  >
                    <Grid2X2 size={15} />
                  </button>
                  <button
                    aria-label={t('密钥列表')}
                    onClick={() => setView('list')}
                  >
                    <List size={15} />
                  </button>
                </div>
                <NewCredentialMenu
                  onSelect={(mode) => guard.request(() => begin(mode))}
                />
              </>
            }
          />
          {keys.length > 0 && (
            <h3 className="key-section-title">{ui('Keys', '密钥')}</h3>
          )}
          <div
            className={`key-vault-grid ${view === 'list' ? 'key-vault-list' : ''}`}
          >
            {mode && ['generate', 'import'].includes(mode) && (
              <VaultCard
                title={label || 'New Key'}
                icon={<KeyRound size={26} />}
                detail={
                  <p>
                    {mode === 'generate'
                      ? 'Generate key'
                      : 'Import private key'}
                  </p>
                }
                selected
                onOpen={() => {}}
                onEdit={() => {}}
                actions={[]}
              />
            )}
            {keys
              .filter((k) =>
                (k.name + ' ' + k.algorithm)
                  .toLowerCase()
                  .includes(query.toLowerCase()),
              )
              .map((k) => (
                <VaultCard
                  key={k.privatePath}
                  title={k.name}
                  icon={<KeyRound size={26} />}
                  detail={
                    <p>
                      {k.algorithm || k.publicKey.split(' ')[0]} ·{' '}
                      {k.source === 'system' ? 'SSH Config' : 'Rovide Vault'}
                    </p>
                  }
                  selected={
                    selected?.privatePath === k.privatePath && mode === 'view'
                  }
                  onSelect={() => guard.request(() => begin('view', k))}
                  onOpen={() => guard.request(() => begin('view', k))}
                  onEdit={() => guard.request(() => begin('view', k))}
                  actions={[
                    {
                      label: ui('Edit', '编辑'),
                      action: () => guard.request(() => begin('view', k)),
                    },
                    {
                      label: ui('Export to host', '导出到主机'),
                      action: () =>
                        guard.request(() => {
                          begin('view', k);
                          setExporting(true);
                        }),
                    },
                    {
                      label: ui('Remove', '移除'),
                      action: () => guard.request(() => setRemoving(k)),
                      disabled: k.source !== 'managed',
                      danger: true,
                    },
                  ]}
                />
              ))}
          </div>
          {identities.length > 0 && (
            <h3 className="key-section-title">{ui('Identities', '身份')}</h3>
          )}
          <div className="key-vault-grid">
            {mode === 'identity' && !identity.id && (
              <VaultCard
                title={identity.name || 'New Identity'}
                icon={<UserRound size={26} />}
                detail={<p>{identity.username || 'Credentials'}</p>}
                selected
                onOpen={() => {}}
                onEdit={() => {}}
                actions={[]}
              />
            )}
            {identities
              .filter((i) =>
                (i.name + ' ' + i.username)
                  .toLowerCase()
                  .includes(query.toLowerCase()),
              )
              .map((i) => (
                <VaultCard
                  key={i.id}
                  title={i.name}
                  icon={<UserRound size={26} />}
                  detail={
                    <p>
                      {i.username} ·{' '}
                      {i.identityFile ? 'SSH Key' : 'SSH Agent / Config'}
                    </p>
                  }
                  selected={identity.id === i.id && isIdentity}
                  onSelect={() =>
                    guard.request(() => begin('editIdentity', undefined, i))
                  }
                  onOpen={() =>
                    guard.request(() => begin('editIdentity', undefined, i))
                  }
                  onEdit={() =>
                    guard.request(() => begin('editIdentity', undefined, i))
                  }
                  actions={[
                    {
                      label: ui('Edit', '编辑'),
                      action: () =>
                        guard.request(() =>
                          begin('editIdentity', undefined, i),
                        ),
                    },
                  ]}
                />
              ))}
          </div>
          {!loading && !keys.length && !identities.length && (
            <div className="vault-empty-state">
              <KeyRound size={32} />
              <h2>{t('还没有密钥或身份')}</h2>
            </div>
          )}
          {loading && (
            <p className="quiet-empty" role="status">
              {t('正在读取 Key Vault…')}
            </p>
          )}
          {error && !mode && <div className="inline-error">{error}</div>}
        </main>
      )}
      {panel}
      {guard.confirmation}
      <Modal
        open={!!removing}
        title={ui('Remove Key?', '移除密钥？')}
        description={t(
          '仅删除 Rovide 托管密钥。正在被 Host 或 Identity 引用的密钥不能删除。',
        )}
        onClose={() => setRemoving(null)}
      >
        <div className="dialog-actions">
          <Button variant="outline" onClick={() => setRemoving(null)}>
            {t('取消')}
          </Button>
          <Button
            onClick={() => {
              if (removing?.id)
                void backend
                  .removeKey(removing.id)
                  .then(async () => {
                    setRemoving(null);
                    setMode(null);
                    await load();
                  })
                  .catch((e) => setError(String(e)));
            }}
          >
            Remove
          </Button>
        </div>
        {error && (
          <div role="alert" className="inline-error">
            {error}
          </div>
        )}
      </Modal>
    </div>
  );
}

function NewCredentialMenu({
  onSelect,
}: {
  onSelect: (mode: KeyMode) => void;
}) {
  return (
    <AnchoredPopover
      label="New Key"
      icon={
        <>
          <Plus size={14} />
          <span>{ui('New Key', '新建密钥')}</span>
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
            onClick={() => onSelect(type as KeyMode)}
          >
            {text}
          </button>
        ))}
      </div>
    </AnchoredPopover>
  );
}
