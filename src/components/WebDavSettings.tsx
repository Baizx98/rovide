import { Select } from './ui/Select';
import { useEffect, useState } from 'react';
import { Cloud, Link, LockKeyhole, UserRound, Eye, EyeOff } from 'lucide-react';
import { backend, desktop } from '../lib/backend';
import { Button } from './ui/button';

export function WebDavSettings() {
  const [endpoint, setEndpoint] = useState('');
  const [preset, setPreset] = useState('custom');
  const [verified, setVerified] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [hasPassword, setHasPassword] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (!desktop) return;
    let active = true;
    void backend
      .webdavSettings()
      .then((value) => {
        if (!active) return;
        setEndpoint(value.endpoint);
        setUsername(value.username);
        setHasPassword(value.hasPassword);
        setReady(true);
      })
      .catch((e) => {
        if (active) setError(String(e));
      });
    return () => {
      active = false;
    };
  }, []);
  const save = async () => {
    setBusy(true);
    setError('');
    setSaved(false);
    try {
      await backend.saveWebdavSettings(endpoint, username, password);
      const value = await backend.webdavSettings();
      setEndpoint(value.endpoint);
      setUsername(value.username);
      setHasPassword(value.hasPassword);
      setPassword('');
      setSaved(true);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="webdav-settings">
      <h3>
        <Cloud size={15} />
        Vault 云同步
      </h3>
      <p className="form-note">保存账号或验证连接；同步功能尚未接入。</p>
      <fieldset
        disabled={!desktop || !ready || busy}
        onChange={() => setVerified('')}
      >
        <div className="webdav-endpoint-row">
          <Select
            label="WebDAV preset"
            value={preset}
            options={[
              { value: 'custom', label: 'Custom WebDAV' },
              { value: 'nutstore', label: '坚果云' },
              { value: 'nextcloud', label: 'Nextcloud' },
            ]}
            onChange={(v) => {
              setPreset(v);
              setVerified('');
              setSaved(false);
              if (v === 'nutstore')
                setEndpoint('https://dav.jianguoyun.com/dav/');
              else if (v === 'nextcloud')
                setEndpoint('https://your-server/remote.php/dav/files/');
            }}
          />
          <Select
            label="WebDAV protocol"
            value={endpoint.startsWith('http://') ? 'http' : 'https'}
            options={[
              { value: 'https', label: 'HTTPS' },
              { value: 'http', label: 'HTTP' },
            ]}
            onChange={(v) => {
              setEndpoint(v + '://' + endpoint.replace(/^https?:\/\//, ''));
              setVerified('');
              setSaved(false);
            }}
          />
        </div>
        <div className="webdav-account-card">
          <label className="icon-field">
            <Link size={15} />
            <input
              aria-label="WebDAV 服务地址"
              placeholder="WebDAV URL · https://…/dav/"
              value={endpoint}
              onChange={(e) => {
                setEndpoint(e.target.value);
                setSaved(false);
              }}
            />
          </label>
          <label className="icon-field">
            <UserRound size={15} />
            <input
              aria-label="WebDAV 账号"
              placeholder="WebDAV account"
              autoComplete="off"
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                setSaved(false);
              }}
            />
          </label>
          <label className="icon-field">
            <LockKeyhole size={15} />
            <input
              aria-label="WebDAV 密码"
              placeholder={
                hasPassword
                  ? 'Password · 留空保留已保存密码'
                  : 'Password / App password'
              }
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setSaved(false);
              }}
            />
            <button
              type="button"
              className="password-visibility"
              aria-label={showPassword ? '隐藏密码' : '显示密码'}
              aria-pressed={showPassword}
              onClick={() => setShowPassword((v) => !v)}
            >
              {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </label>
        </div>
        <div className="webdav-action-row">
          <Button
            variant="outline"
            size="sm"
            disabled={
              !endpoint.trim() ||
              !username.trim() ||
              (!password && !hasPassword)
            }
            onClick={async () => {
              setBusy(true);
              setError('');
              setVerified('');
              try {
                setVerified(
                  await backend.testWebdav(endpoint, username, password),
                );
              } catch (e) {
                setError(String(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? '处理中…' : '验证连接'}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={
              !endpoint.trim() ||
              !username.trim() ||
              (!password && !hasPassword)
            }
            onClick={() => void save()}
          >
            {busy ? '保存中…' : '保存账号'}
          </Button>
        </div>
      </fieldset>
      {endpoint.startsWith('http://') && (
        <p className="form-note">HTTP 不提供传输加密，建议配置 HTTPS 服务。</p>
      )}
      {saved && (
        <p className="form-note" role="status">
          账号已保存在本机安全存储；尚未连接或同步。
        </p>
      )}
      {verified && (
        <p className="form-note" role="status">
          {verified}
        </p>
      )}
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
