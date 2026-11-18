import { t } from '../lib/i18n';
import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Folder, RefreshCw } from 'lucide-react';
import { backend } from '../lib/backend';
import { Modal } from './Modal';
import { Button } from './ui/button';
export interface DirectorySource {
  kind: 'local' | 'ssh' | 'wsl';
  hostId?: string;
  distribution?: string;
}
export function parentDirectory(
  path: string,
  kind: DirectorySource['kind'],
): string {
  const separator = kind === 'local' ? '\\' : '/';
  const normalized = kind === 'local' ? path.replaceAll('/', '\\') : path;
  const trimmed = normalized.replace(/[\\/]+$/, '');
  const end = trimmed.lastIndexOf(separator);
  if (kind === 'local') {
    if (/^[a-z]:$/i.test(trimmed)) return `${trimmed}\\`;
    const parent = end < 0 ? normalized : trimmed.slice(0, end);
    return /^[a-z]:$/i.test(parent) ? `${parent}\\` : parent || normalized;
  }
  return end <= 0 ? '/' : trimmed.slice(0, end);
}
export function DirectoryPicker({
  open,
  source,
  initial,
  onClose,
  onSelect,
}: {
  open: boolean;
  source: DirectorySource;
  initial: string;
  onClose: () => void;
  onSelect: (path: string) => void;
}) {
  const [path, setPath] = useState(initial),
    [input, setInput] = useState(initial);
  const [folders, setFolders] = useState<{ name: string; path: string }[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const generation = useRef(0);
  const load = async (target: string) => {
    const token = ++generation.current;
    setBusy(true);
    setError('');
    setFolders([]);
    try {
      const result = await backend.readProject(
        source.hostId,
        target,
        '',
        'list',
        source.kind,
        source.distribution,
      );
      if (token !== generation.current) return;
      setPath(target);
      setInput(target);
      setFolders((result.entries ?? []).filter((e) => e.directory));
    } catch (e) {
      if (token === generation.current) setError(String(e));
    } finally {
      if (token === generation.current) setBusy(false);
    }
  };
  useEffect(() => {
    if (open) void load(initial);
    return () => {
      generation.current++;
    };
  }, [open, source.kind, source.hostId, source.distribution]);
  const join = (relative: string) =>
    `${path.replace(/[\\/]+$/, '')}${source.kind === 'local' ? '\\' : '/'}${relative.replaceAll('/', source.kind === 'local' ? '\\' : '/')}`;
  return (
    <Modal
      title={t('选择项目目录')}
      description=""
      open={open}
      onClose={onClose}
    >
      <div className="directory-location">
        <button
          className="icon-button"
          title={t('上级目录')}
          aria-label={t('上级目录')}
          disabled={busy}
          onClick={() => void load(parentDirectory(path, source.kind))}
        >
          <ArrowUp size={14} />
        </button>
        <input
          aria-label={t('浏览目录路径')}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void load(input);
            }
          }}
        />
        <button
          className="icon-button"
          aria-label={t('转到目录')}
          disabled={busy}
          onClick={() => void load(input)}
        >
          <RefreshCw size={14} />
        </button>
      </div>
      <div className="directory-folders">
        {folders.map((folder) => (
          <button
            key={folder.path}
            onClick={() => void load(join(folder.path))}
          >
            <Folder size={15} />
            {folder.name}
          </button>
        ))}
        {busy && <div className="empty-caption">{t('读取目录…')}</div>}
        {!busy && !error && !folders.length && (
          <div className="empty-caption">{t('没有子目录')}</div>
        )}
      </div>
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        <Button variant="outline" onClick={onClose}>
          {t('取消')}
        </Button>
        <Button
          disabled={busy || !!error || !path}
          onClick={() => {
            onSelect(path);
            onClose();
          }}
        >
          {t('选择此目录')}
        </Button>
      </div>
    </Modal>
  );
}
