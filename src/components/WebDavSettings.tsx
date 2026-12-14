import { t, ui } from '../lib/i18n';
import { Select } from './ui/Select';
import { useEffect, useRef, useState } from 'react';
import {
  Cloud,
  CloudOff,
  Link,
  LockKeyhole,
  UserRound,
  Eye,
  EyeOff,
  RefreshCw,
  ArrowUp,
  ArrowDown,
  AlertTriangle,
  KeyRound,
  Server,
  ShieldCheck,
} from 'lucide-react';
import { backend, desktop } from '../lib/backend';
import {
  webdavDirectory,
  type WebdavSyncStatus,
  type WebdavSyncPreview,
  type SyncChoice,
} from '../lib/webdav-sync';
import { Button } from './ui/button';
import { Modal } from './Modal';

export function WebDavSettings() {
  const [endpoint, setEndpoint] = useState('https://dav.jianguoyun.com/dav/'),
    [preset, setPreset] = useState('nutstore');
  const [username, setUsername] = useState(''),
    [password, setPassword] = useState('');
  const [hasPassword, setHasPassword] = useState(false),
    [showPassword, setShowPassword] = useState(false);
  const [savedAccount, setSavedAccount] = useState({
    endpoint: '',
    username: '',
  });
  const [ready, setReady] = useState(false),
    [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState<WebdavSyncStatus>();
  const [preview, setPreview] = useState<WebdavSyncPreview>();
  const [choices, setChoices] = useState<Record<string, SyncChoice>>({});
  const [phrase, setPhrase] = useState('');
  const [operation, setOperation] = useState('');
  const [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [confirm, setConfirm] = useState<'disable' | 'forget'>();
  const [reviewPage, setReviewPage] = useState(0);
  const mounted = useRef(true),
    sequence = useRef(0),
    locked = useRef(false),
    requestId = useRef<string | undefined>(undefined);
  const working = !!operation || !!status?.busy;
  const directory = webdavDirectory(endpoint);
  const credentialReady =
    !!password ||
    (hasPassword &&
      webdavDirectory(savedAccount.endpoint) === directory &&
      savedAccount.username === username.trim());
  const valid = !!directory && !!username.trim() && credentialReady;
  const phraseValid =
    [...phrase].length >= 12 && new TextEncoder().encode(phrase).length <= 1024;
  const phaseNames: Record<string, string> = {
    reading_local: ui('Reading local vault', '正在读取本地资料库'),
    downloading: ui('Reading cloud snapshot', '正在读取云端快照'),
    decrypting: ui('Unlocking encrypted snapshot', '正在解密快照'),
    encrypting: ui('Encrypting merged data', '正在加密合并数据'),
    validating_local: ui(
      'Validating keys and local changes',
      '正在校验密钥与本地变更',
    ),
    checking_server: ui(
      'Checking safe cloud writes',
      '正在校验云端安全提交能力',
    ),
    committing: ui('Committing cloud snapshot', '正在提交云端快照'),
    applying: ui('Applying local transaction', '正在应用本地事务'),
    review: ui('Ready for review', '等待确认变更'),
    complete: ui('Sync complete', '同步完成'),
    cancelled: ui('Sync cancelled', '同步已取消'),
  };
  const refreshStatus = async () => {
    const value = await backend.webdavSyncStatus();
    if (mounted.current) {
      setStatus(value);
      if (value.requestId) requestId.current = value.requestId;
    }
    return value;
  };
  useEffect(() => {
    mounted.current = true;
    let active = true;
    if (desktop)
      void Promise.all([backend.webdavSettings(), backend.webdavSyncStatus()])
        .then(([account, state]) => {
          if (!active || !mounted.current) return;
          setEndpoint(account.endpoint || 'https://dav.jianguoyun.com/dav/');
          setUsername(account.username);
          setHasPassword(account.hasPassword);
          setSavedAccount({
            endpoint: account.endpoint,
            username: account.username,
          });
          if (
            !account.endpoint ||
            account.endpoint.includes('dav.jianguoyun.com')
          )
            setPreset('nutstore');
          else setPreset('custom');
          setStatus(state);
          requestId.current = state.requestId ?? undefined;
          setReady(true);
          if (state.error) setError(state.error);
        })
        .catch((error) => {
          if (active && mounted.current) setError(String(error));
        });
    return () => {
      active = false;
      mounted.current = false;
      sequence.current++;
      if (requestId.current)
        void backend.cancelWebdavSync(requestId.current).catch(() => {});
    };
  }, []);
  useEffect(() => {
    if (!desktop || !working) return;
    const timer = window.setInterval(
      () => void refreshStatus().catch(() => {}),
      800,
    );
    return () => clearInterval(timer);
  }, [working]);
  const perform = async (
    name: string,
    task: (active: () => boolean) => Promise<void>,
  ) => {
    if (locked.current || status?.busy) return;
    locked.current = true;
    const token = ++sequence.current;
    const active = () => mounted.current && sequence.current === token;
    setOperation(name);
    setError('');
    setNotice('');
    try {
      await task(active);
    } catch (error) {
      if (active()) {
        setError(String(error));
        if (name === 'commit') {
          setPreview(undefined);
          requestId.current = undefined;
        }
      }
    } finally {
      if (active()) {
        locked.current = false;
        setOperation('');
        try {
          await refreshStatus();
        } catch (error) {
          if (active()) setError(String(error));
        }
      }
    }
  };
  const changed = () => {
    setDirty(true);
    setNotice('');
  };
  const save = () =>
    perform('account', async (active) => {
      await backend.saveWebdavSettings(endpoint, username.trim(), password);
      const account = await backend.webdavSettings();
      if (!active()) return;
      setEndpoint(account.endpoint);
      setUsername(account.username);
      setHasPassword(account.hasPassword);
      setSavedAccount({
        endpoint: account.endpoint,
        username: account.username,
      });
      setPassword('');
      setDirty(false);
      setNotice(ui('Account saved on this device.', '账号已保存在本机。'));
    });
  const begin = () =>
    perform('preview', async (active) => {
      const id = crypto.randomUUID();
      requestId.current = id;
      const value = await backend.previewWebdavSync(phrase, id);
      if (!active()) return;
      setPreview(value);
      setChoices({});
      setPhrase('');
      setReviewPage(0);
    });
  const commit = () =>
    perform('commit', async (active) => {
      if (!preview) return;
      await backend.commitWebdavSync(
        preview.id,
        preview.changes
          .filter((change) => change.conflict)
          .map((change) => ({ id: change.id, choice: choices[change.id] })),
      );
      window.dispatchEvent(new Event('rovide:vault-synced'));
      if (!active()) return;
      setPreview(undefined);
      setChoices({});
      requestId.current = undefined;
      setNotice(ui('Hosts and keys are synchronized.', 'Host 与密钥已同步。'));
    });
  const cancel = async () => {
    setError('');
    try {
      await backend.cancelWebdavSync(
        requestId.current ?? status?.requestId ?? undefined,
      );
      if (!mounted.current) return;
      sequence.current++;
      locked.current = false;
      setOperation('');
      setPreview(undefined);
      setPhrase('');
      setChoices({});
      requestId.current = undefined;
      setNotice(ui('This sync was cancelled.', '已取消本次同步。'));
      await refreshStatus();
    } catch (error) {
      if (mounted.current) setError(String(error));
    }
  };
  const unresolved =
    preview?.changes.filter((change) => change.conflict && !choices[change.id])
      .length ?? 0;
  const fieldNames: Record<string, string> = {
    host: ui('Host settings', '主机配置'),
    keyRef: ui('Key binding', '密钥绑定'),
    keyHint: ui('Key reference', '密钥引用'),
    password: ui('Saved password', '已保存密码'),
    proxyPassword: ui('Proxy password', '代理密码'),
    privateKey: ui('Private key content', '私钥内容'),
    publicKey: ui('Public key', '公钥'),
    name: ui('Name', '名称'),
    username: ui('Username', '用户名'),
    systemAlias: ui('SSH Config source', 'SSH Config 来源'),
  };
  const actionNames: Record<string, string> = {
    upload: ui('Upload', '上传'),
    download: ui('Download', '下载'),
    delete: ui('Delete', '删除'),
    conflict: ui('Resolve conflict', '处理冲突'),
  };
  return (
    <section className="webdav-settings sync-settings">
      <div className="sync-overview">
        <span className="sync-overview-icon">
          <Cloud size={24} />
        </span>
        <div>
          <h3>{ui('Vault cloud sync', '资料库云同步')}</h3>
          <p>
            {ui(
              'Encrypted host and key synchronization over WebDAV.',
              '通过 WebDAV 加密同步 Host、身份与托管密钥。',
            )}
          </p>
        </div>
        <span className="sync-state-badge">
          {status?.enabled ? ui('Linked', '已关联') : ui('Disabled', '未启用')}
        </span>
      </div>
      <div className="sync-policy">
        <ShieldCheck size={16} />
        <p>
          {ui(
            'Review changes before applying them. Private keys and saved credentials are encrypted with a separate sync passphrase.',
            '应用前先预览变更。私钥和保存的连接凭据使用独立的同步口令加密。',
          )}
        </p>
      </div>
      <fieldset
        className="sync-account-fields"
        disabled={!desktop || !ready || working || !!preview}
        onChange={changed}
      >
        <div className="webdav-endpoint-row">
          <Select
            label={ui('WebDAV provider', 'WebDAV 服务')}
            value={preset}
            options={[
              { value: 'custom', label: ui('Custom WebDAV', '自定义 WebDAV') },
              { value: 'nutstore', label: t('坚果云') },
              { value: 'nextcloud', label: 'Nextcloud' },
            ]}
            onChange={(value) => {
              setPreset(value);
              changed();
              if (value === 'nutstore')
                setEndpoint('https://dav.jianguoyun.com/dav/');
              else if (value === 'nextcloud') setEndpoint('');
            }}
          />
        </div>
        <label className="sync-field">
          <span>{t('WebDAV 服务地址')}</span>
          <div className="icon-field">
            <Link size={15} />
            <input
              aria-label={t('WebDAV 服务地址')}
              placeholder={
                preset === 'nextcloud'
                  ? 'https://cloud.example/remote.php/dav/files/username/'
                  : 'https://dav.jianguoyun.com/dav/'
              }
              value={endpoint}
              onChange={(event) => setEndpoint(event.target.value)}
            />
          </div>
        </label>
        <div className="sync-fixed-path">
          <span>{ui('Sync directory · fixed', '同步目录 · 固定后缀')}</span>
          <code>
            {directory ||
              ui('Enter a valid service URL above', '请先填写有效的服务地址')}
          </code>
          <small>
            {ui(
              'Rovide automatically appends /rovide/.',
              'Rovide 自动追加 /rovide/，无需手动填写。',
            )}
          </small>
        </div>
        <label className="sync-field">
          <span>{t('WebDAV 账号')}</span>
          <div className="icon-field">
            <UserRound size={15} />
            <input
              aria-label={t('WebDAV 账号')}
              autoComplete="username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
            />
          </div>
        </label>
        <label className="sync-field">
          <span>{ui('Application password', '应用专用密码')}</span>
          <div className="icon-field">
            <LockKeyhole size={15} />
            <input
              aria-label={t('WebDAV 密码')}
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              placeholder={
                hasPassword
                  ? ui(
                      'Leave blank to keep the saved password',
                      '留空保留已保存密码',
                    )
                  : ui('WebDAV application password', 'WebDAV 应用专用密码')
              }
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <button
              type="button"
              className="password-visibility"
              aria-label={showPassword ? t('隐藏密码') : t('显示密码')}
              aria-pressed={showPassword}
              onClick={() => setShowPassword(!showPassword)}
            >
              {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>
        </label>
        {(preset === 'nutstore' || endpoint.includes('jianguoyun.com')) && (
          <p className="sync-help">
            {ui(
              'Nutstore requires an application password from Account → Security → Third-party applications.',
              '坚果云请使用“账户信息 → 安全选项 → 第三方应用管理”生成的应用密码。',
            )}
          </p>
        )}
        <div className="webdav-action-row">
          <Button
            type="button"
            variant="outline"
            disabled={!valid}
            onClick={() =>
              void perform('test', async (active) => {
                const result = await backend.testWebdav(
                  endpoint,
                  username.trim(),
                  password,
                );
                if (active()) setNotice(result);
              })
            }
          >
            {operation === 'test' ? t('处理中…') : t('验证连接')}
          </Button>
          <Button type="button" disabled={!valid} onClick={() => void save()}>
            {operation === 'account' ? t('保存中…') : t('保存账号')}
          </Button>
        </div>
      </fieldset>
      {endpoint.startsWith('http://') && (
        <p className="sync-help">
          {t('HTTP 不提供传输加密，建议配置 HTTPS 服务。')}
        </p>
      )}
      {dirty && (
        <p className="sync-help">
          {ui(
            'Save account changes before synchronizing.',
            '账号信息已修改，请先保存再同步。',
          )}
        </p>
      )}
      {ready && hasPassword && (
        <div className="sync-workflow">
          <div className="sync-status-line">
            <div>
              <strong>
                {status?.enabled
                  ? ui('Review and sync', '预览与同步')
                  : ui('Enable cloud sync', '启用云同步')}
              </strong>
              <small>
                {status?.lastSync
                  ? ui('Last successful sync · ', '上次成功同步 · ') +
                    new Date(status.lastSync).toLocaleString()
                  : ui('No successful sync yet', '尚未完成首次同步')}
              </small>
            </div>
            <Button
              variant="outline"
              disabled={working || dirty}
              onClick={() =>
                status?.enabled
                  ? setConfirm('disable')
                  : void perform('enable', async (active) => {
                      await backend.enableWebdavSync(true);
                      if (active())
                        setNotice(
                          ui(
                            'Linked. Enter your sync passphrase to preview.',
                            '已启用，请输入同步口令并预览变更。',
                          ),
                        );
                    })
              }
            >
              {status?.enabled
                ? ui('Disable', '停用同步')
                : ui('Enable', '启用')}
            </Button>
          </div>
          {status?.enabled && !preview && (
            <div className="sync-unlock">
              <label className="sync-field">
                <span>{ui('Sync encryption passphrase', '同步加密口令')}</span>
                <div className="icon-field">
                  <KeyRound size={15} />
                  <input
                    aria-label={ui(
                      'Sync encryption passphrase',
                      '同步加密口令',
                    )}
                    type="password"
                    autoComplete="off"
                    value={phrase}
                    disabled={working || dirty}
                    onChange={(event) => setPhrase(event.target.value)}
                  />
                </div>
              </label>
              <p className="sync-help">
                {ui(
                  'Use the same passphrase on every device, at least 12 characters. It is separate from the WebDAV password and is cleared when you leave this page.',
                  '各设备使用同一口令，至少 12 个字符。它与 WebDAV 密码不同，离开页面后会清除。',
                )}
              </p>
              <Button
                disabled={working || dirty || !phraseValid}
                onClick={() => void begin()}
              >
                <RefreshCw size={14} />
                {ui('Preview changes', '预览同步变更')}
              </Button>
            </div>
          )}
          {(operation === 'preview' ||
            operation === 'commit' ||
            (status?.busy && !!status?.requestId)) && (
            <div className="sync-progress" role="status">
              <RefreshCw size={16} className="spin" />
              <span>
                {phaseNames[status?.phase ?? ''] ??
                  ui('Preparing synchronization…', '正在准备同步…')}
              </span>
              {!status?.committing && (
                <button onClick={() => void cancel()}>
                  {ui('Cancel this sync', '取消本次')}
                </button>
              )}
            </div>
          )}
          {status?.committing && (
            <p className="sync-help">
              {ui(
                'Finishing the confirmed transaction. Disabling is available when it completes.',
                '正在完成已确认的原子提交，完成后可停用同步。',
              )}
            </p>
          )}
          {preview && (
            <div className="sync-review">
              <div className="sync-counts">
                <span>
                  <Server size={16} />
                  <strong>{preview.hosts}</strong> Host
                </span>
                <span>
                  <KeyRound size={16} />
                  <strong>{preview.keys}</strong> {ui('keys', '密钥')}
                </span>
                <span>
                  <UserRound size={16} />
                  <strong>{preview.identities}</strong>{' '}
                  {ui('identities', '身份')}
                </span>
              </div>
              <details className="sync-scope-notes">
                <summary>
                  {ui(
                    'Sync scope and device bindings',
                    '同步范围与设备绑定说明',
                  )}
                </summary>
                {preview.warnings.map((warning, index) => (
                  <p key={index}>{warning}</p>
                ))}
              </details>
              {preview.conflicts > 0 && (
                <div className="sync-conflict-summary">
                  <AlertTriangle size={16} />
                  <strong>
                    {ui('Conflicts to resolve · ', '待处理冲突 · ')}
                    {unresolved}
                  </strong>
                  <div>
                    <button
                      disabled={working}
                      onClick={() =>
                        setChoices(
                          Object.fromEntries(
                            preview.changes
                              .filter((c) => c.conflict)
                              .map((c) => [c.id, 'local']),
                          ),
                        )
                      }
                    >
                      {ui('Keep all local', '全部保留本地')}
                    </button>
                    <button
                      disabled={working}
                      onClick={() =>
                        setChoices(
                          Object.fromEntries(
                            preview.changes
                              .filter((c) => c.conflict)
                              .map((c) => [c.id, 'cloud']),
                          ),
                        )
                      }
                    >
                      {ui('Use all cloud', '全部采用云端')}
                    </button>
                  </div>
                </div>
              )}
              <div className="sync-change-list">
                {preview.changes.length ? (
                  preview.changes
                    .slice(reviewPage * 20, reviewPage * 20 + 20)
                    .map((change) => (
                      <article key={change.id} data-conflict={change.conflict}>
                        <header>
                          {change.action === 'upload' ? (
                            <ArrowUp size={15} />
                          ) : change.action === 'download' ? (
                            <ArrowDown size={15} />
                          ) : (
                            <AlertTriangle size={15} />
                          )}
                          <strong>{change.name}</strong>
                          <span>{actionNames[change.action]}</span>
                        </header>
                        <div className="sync-versions">
                          <div>
                            <small>{ui('LOCAL', '本地')}</small>
                            <strong>
                              {change.local?.name ??
                                ui('Deleted / absent', '已删除或不存在')}
                            </strong>
                            <code>{change.local?.detail ?? '—'}</code>
                          </div>
                          <div>
                            <small>{ui('CLOUD', '云端')}</small>
                            <strong>
                              {change.cloud?.name ??
                                ui('Deleted / absent', '已删除或不存在')}
                            </strong>
                            <code>{change.cloud?.detail ?? '—'}</code>
                          </div>
                        </div>
                        {change.fields.length > 0 && (
                          <p className="sync-help">
                            {ui('Changed fields · ', '差异字段 · ')}
                            {change.fields
                              .map((field) => fieldNames[field] ?? field)
                              .join(' · ')}
                          </p>
                        )}
                        {change.conflict && (
                          <div
                            className="sync-resolution"
                            role="group"
                            aria-label={ui(
                              'Resolve ' + change.name,
                              '处理 ' + change.name + ' 的冲突',
                            )}
                          >
                            {(['local', 'cloud'] as const).map((choice) => (
                              <button
                                key={choice}
                                disabled={working}
                                aria-pressed={choices[change.id] === choice}
                                onClick={() =>
                                  setChoices((old) => ({
                                    ...old,
                                    [change.id]: choice,
                                  }))
                                }
                              >
                                {choice === 'local'
                                  ? ui('Keep local', '保留本地')
                                  : ui('Use cloud', '采用云端')}
                              </button>
                            ))}
                          </div>
                        )}
                      </article>
                    ))
                ) : (
                  <p className="sync-help">
                    {ui(
                      'Both devices contain the same data. You can confirm to record this baseline.',
                      '本地与云端内容一致，可确认以记录同步基线。',
                    )}
                  </p>
                )}
              </div>
              {preview.changes.length > 20 && (
                <nav
                  className="sync-review-pages"
                  aria-label={ui('Change pages', '变更列表分页')}
                >
                  <button
                    disabled={working || reviewPage === 0}
                    onClick={() => setReviewPage((page) => page - 1)}
                  >
                    {ui('Previous', '上一页')}
                  </button>
                  <span>
                    {reviewPage + 1} / {Math.ceil(preview.changes.length / 20)}
                  </span>
                  <button
                    disabled={
                      working || (reviewPage + 1) * 20 >= preview.changes.length
                    }
                    onClick={() => setReviewPage((page) => page + 1)}
                  >
                    {ui('Next', '下一页')}
                  </button>
                </nav>
              )}
              <div className="sync-review-actions">
                <Button
                  variant="outline"
                  disabled={working}
                  onClick={() => void cancel()}
                >
                  {ui('Cancel preview', '取消预览')}
                </Button>
                <Button
                  disabled={working || unresolved > 0}
                  onClick={() => void commit()}
                >
                  {working ? t('处理中…') : ui('Confirm sync', '确认同步')}
                </Button>
              </div>
            </div>
          )}
          <button
            className="sync-forget"
            disabled={working}
            onClick={() => setConfirm('forget')}
          >
            <CloudOff size={14} />
            {ui('Unlink and forget this account', '解除关联并忘记账号')}
          </button>
        </div>
      )}
      {!desktop && (
        <p className="sync-help">
          {ui(
            'Cloud sync is available in the desktop app.',
            '云同步需要在桌面应用中使用。',
          )}
        </p>
      )}
      {notice && (
        <p className="sync-notice" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="sync-error" role="alert">
          {error}
        </p>
      )}
      <Modal
        title={
          confirm === 'forget'
            ? ui('Unlink cloud account?', '解除云端账号关联？')
            : ui('Disable cloud sync?', '停用云同步？')
        }
        description={
          confirm === 'forget'
            ? ui(
                'Remove the saved WebDAV account and local sync baseline. Local hosts, keys, and the cloud vault remain available.',
                '移除本机保存的 WebDAV 账号与同步基线。本地 Host、密钥和已有云端快照都会保留。',
              )
            : ui(
                'Cancel pending work and stop synchronization. Your account, local data, and cloud vault are retained.',
                '取消待处理任务并停用同步，保留账号、本地数据和云端资料库。',
              )
        }
        open={!!confirm}
        onClose={() => {
          if (!working) setConfirm(undefined);
        }}
      >
        <div className="dialog-actions">
          <Button
            variant="outline"
            disabled={working}
            onClick={() => setConfirm(undefined)}
          >
            {t('取消')}
          </Button>
          <Button
            disabled={working}
            onClick={() =>
              void perform(
                confirm === 'forget' ? 'forget' : 'disable',
                async (active) => {
                  if (confirm === 'forget') await backend.forgetWebdavAccount();
                  else await backend.enableWebdavSync(false);
                  if (!active()) return;
                  setConfirm(undefined);
                  setPreview(undefined);
                  setChoices({});
                  setPhrase('');
                  requestId.current = undefined;
                  if (confirm === 'forget') {
                    setEndpoint('');
                    setUsername('');
                    setPassword('');
                    setHasPassword(false);
                    setSavedAccount({ endpoint: '', username: '' });
                    setDirty(false);
                  }
                  setNotice(
                    confirm === 'forget'
                      ? ui(
                          'Account unlinked. Local and cloud data were retained.',
                          '账号已解除关联，本地和云端数据均已保留。',
                        )
                      : ui('Synchronization disabled.', '云同步已停用。'),
                  );
                },
              )
            }
          >
            {working
              ? t('处理中…')
              : confirm === 'forget'
                ? ui('Unlink account', '解除关联')
                : ui('Disable sync', '停用同步')}
          </Button>
        </div>
      </Modal>
    </section>
  );
}
