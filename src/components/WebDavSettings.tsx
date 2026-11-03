import { useEffect, useState } from 'react';
import { Cloud, Link, LockKeyhole, UserRound } from 'lucide-react';
import { backend, desktop } from '../lib/backend';
import { Button } from './ui/button';

export function WebDavSettings() {
  const [endpoint, setEndpoint] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [hasPassword, setHasPassword] = useState(false);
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
      <p className="form-note">
        默认纳入管理。当前仅保存账号，同步引擎尚未接入，不会发起网络请求。
      </p>
      <fieldset disabled={!desktop || !ready || busy}>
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
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              setSaved(false);
            }}
          />
        </label>
        <Button
          variant="outline"
          size="sm"
          disabled={
            !endpoint.trim() || !username.trim() || (!password && !hasPassword)
          }
          onClick={() => void save()}
        >
          {busy ? '保存中…' : '保存账号'}
        </Button>
      </fieldset>
      {endpoint.startsWith('http://') && (
        <p className="form-note">HTTP 不提供传输加密，建议配置 HTTPS 服务。</p>
      )}
      {saved && (
        <p className="form-note" role="status">
          账号已保存在本机安全存储；尚未连接或同步。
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
