import { t } from '../lib/i18n';
import { useEffect, useState } from 'react';
import { ArrowUp, File, Folder, RefreshCw } from 'lucide-react';
import { backend, desktop } from '../lib/backend';
export function FilePreview({
  hostId,
  root,
}: {
  hostId?: string;
  root?: string;
}) {
  const [path, setPath] = useState('');
  const [entries, setEntries] = useState<
    { name: string; path: string; directory: boolean }[]
  >([]);
  const [file, setFile] = useState<{ path: string; content: string }>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const load = async (directory: string) => {
    if (!hostId || !root || !desktop) return;
    setLoading(true);
    setError('');
    try {
      const data = await backend.readProject(hostId, root, directory, 'list');
      setEntries(data.entries ?? []);
      setPath(directory);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    setPath('');
    setFile(undefined);
    setEntries([]);
    void load('');
  }, [hostId, root]);
  const read = async (path: string) => {
    if (!hostId || !root) return;
    setError('');
    setLoading(true);
    try {
      const data = await backend.readProject(hostId, root, path, 'read');
      setFile({ path, content: data.content ?? '' });
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  };
  if (!hostId || !root)
    return (
      <div className="quiet-empty">
        {t('为项目关联 SSH 主机后可预览文件。')}
      </div>
    );
  return (
    <div className="file-view">
      <div className="file-browser">
        <div className="file-browser-header">
          <button
            className="icon-button"
            aria-label={t('上级目录')}
            disabled={!path || loading}
            onClick={() => void load(path.split('/').slice(0, -1).join('/'))}
          >
            <ArrowUp size={14} />
          </button>
          <span title={`${root}/${path}`}>
            {path.split('/').at(-1) || root.split('/').at(-1) || '/'}
          </span>
          <button
            className="icon-button"
            aria-label={t('刷新文件')}
            disabled={loading || !desktop}
            onClick={() => void load(path)}
          >
            <RefreshCw size={13} />
          </button>
        </div>
        <div className="file-entries">
          {entries.map((entry) => (
            <button
              className={file?.path === entry.path ? 'selected' : ''}
              key={entry.path}
              onClick={() =>
                entry.directory ? void load(entry.path) : void read(entry.path)
              }
            >
              {entry.directory ? <Folder size={14} /> : <File size={14} />}
              <span>{entry.name}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="file-document">
        {file && (
          <div className="file-document-header">
            {file.path}
            <span>{t('只读')}</span>
          </div>
        )}
        {error ? (
          <div className="inline-error" role="alert">
            {error}
          </div>
        ) : file ? (
          <pre>{file.content}</pre>
        ) : (
          <div className="quiet-empty">
            {loading
              ? t('正在读取…')
              : desktop
                ? t('选择文件预览')
                : t('文件预览需要桌面应用。')}
          </div>
        )}
      </div>
    </div>
  );
}
