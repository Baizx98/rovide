import { t } from '../lib/i18n';
import { useEffect, useState } from 'react';
import { Plus, UserRound } from 'lucide-react';
import {
  backend,
  desktop,
  type Identity,
  type PublicKey,
} from '../lib/backend';
import { Modal } from './Modal';
import { Button } from './ui/button';
export function IdentityManager() {
  const [items, setItems] = useState<Identity[]>([]),
    [keys, setKeys] = useState<PublicKey[]>([]),
    [editing, setEditing] = useState<Identity | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const load = () => {
    if (desktop)
      void Promise.all([backend.identities(), backend.keys()])
        .then(([values, keys]) => {
          setItems(values);
          setKeys(keys);
        })
        .catch((e) => setError(String(e)));
  };
  useEffect(load, []);
  return (
    <section className="identity-library">
      <header>
        <h2>Identities</h2>
        <Button
          variant="outline"
          size="sm"
          disabled={!desktop}
          onClick={() =>
            setEditing({ id: '', name: '', username: '', identityFile: null })
          }
        >
          <Plus size={13} />
          {t('添加 Identity')}
        </Button>
      </header>
      <div className="identity-list">
        {items.map((item) => (
          <button key={item.id} onClick={() => setEditing({ ...item })}>
            <UserRound size={18} />
            <span>
              {item.name}
              <small>
                {item.username} ·{' '}
                {item.identityFile ? 'SSH Key' : 'SSH Agent / Config'}
              </small>
            </span>
          </button>
        ))}
      </div>
      {!items.length && (
        <div className="empty-caption">{t('暂无 Identity')}</div>
      )}
      {error && <div className="inline-error">{error}</div>}
      <Modal
        title={editing?.id ? t('编辑 Identity') : t('添加 Identity')}
        description={t('复用用户名与密钥引用；私钥内容不会写入 Identity。')}
        open={!!editing}
        onClose={() => setEditing(null)}
      >
        {editing && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setBusy(true);
              void backend
                .saveIdentity(editing)
                .then(() => {
                  setEditing(null);
                  load();
                })
                .catch((e) => setError(String(e)))
                .finally(() => setBusy(false));
            }}
          >
            <label className="form-field">
              {t('名称')}
              <input
                required
                value={editing.name}
                onChange={(e) =>
                  setEditing({ ...editing, name: e.target.value })
                }
              />
            </label>
            <label className="form-field">
              {t('用户名')}
              <input
                required
                value={editing.username}
                onChange={(e) =>
                  setEditing({ ...editing, username: e.target.value })
                }
              />
            </label>
            <label className="form-field">
              SSH Key
              <select
                value={
                  keys.some((k) => k.privatePath === editing.identityFile)
                    ? (editing.identityFile ?? '')
                    : ''
                }
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    identityFile: e.target.value || null,
                  })
                }
              >
                <option value="">SSH Agent / Config</option>
                {keys.map((k) => (
                  <option key={k.privatePath} value={k.privatePath}>
                    {k.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="form-field">
              {t('私钥路径')}
              <input
                value={editing.identityFile ?? ''}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    identityFile: e.target.value || null,
                  })
                }
              />
            </label>
            {error && <div className="inline-error">{error}</div>}
            <div className="dialog-actions">
              <Button type="submit" disabled={busy}>
                {t('保存')}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </section>
  );
}
