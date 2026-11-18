import { t } from '../lib/i18n';
import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  File,
  Folder,
  FolderOpen,
  RefreshCw,
} from 'lucide-react';
import { backend, desktop } from '../lib/backend';
import type { Workspace } from '../lib/workspace';
export interface PreviewDocument {
  path: string;
  content: string;
}
interface Entry {
  name: string;
  path: string;
  directory: boolean;
}
export function ProjectExplorer({
  project,
  onPreview,
}: {
  project?: Workspace;
  onPreview: (file: PreviewDocument) => void;
}) {
  const [directories, setDirectories] = useState<Record<string, Entry[]>>({});
  const [expanded, setExpanded] = useState(new Set(['']));
  const [loading, setLoading] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const [selected, setSelected] = useState('');
  const generation = useRef(0);
  const read = async (path: string, action: 'list' | 'read') => {
    if (!project || !desktop) return;
    const token = generation.current;
    setError('');
    setLoading((s) => new Set([...s, path]));
    try {
      const result = await backend.readProject(
        project.hostId,
        project.directory,
        path,
        action,
        project.kind ?? 'ssh',
        project.distribution,
      );
      if (token !== generation.current) return;
      if (action === 'list')
        setDirectories((s) => ({ ...s, [path]: result.entries ?? [] }));
      else {
        setSelected(path);
        onPreview({ path, content: result.content ?? '' });
      }
    } catch (e) {
      if (token === generation.current) setError(String(e));
    } finally {
      if (token === generation.current)
        setLoading((s) => {
          const n = new Set(s);
          n.delete(path);
          return n;
        });
    }
  };
  useEffect(() => {
    generation.current++;
    setDirectories({});
    setExpanded(new Set(['']));
    setSelected('');
    setError('');
    setLoading(new Set());
    if (
      project &&
      (project.kind === 'local' || project.kind === 'wsl' || project.hostId)
    )
      void read('', 'list');
    return () => {
      generation.current++;
    };
  }, [
    project?.id,
    project?.directory,
    project?.hostId,
    project?.kind,
    project?.distribution,
  ]);
  const toggle = (entry: Entry) => {
    setExpanded((s) => {
      const n = new Set(s);
      if (n.has(entry.path)) n.delete(entry.path);
      else n.add(entry.path);
      return n;
    });
    if (!directories[entry.path]) void read(entry.path, 'list');
  };
  const rows = (path: string, depth: number): React.ReactNode =>
    directories[path]?.map((entry) => (
      <div key={entry.path}>
        <button
          className={`explorer-entry ${selected === entry.path ? 'selected' : ''}`}
          style={{ paddingLeft: 10 + depth * 14 }}
          onClick={() =>
            entry.directory ? toggle(entry) : void read(entry.path, 'read')
          }
          title={entry.path}
        >
          {entry.directory ? (
            expanded.has(entry.path) ? (
              <ChevronDown size={11} />
            ) : (
              <ChevronRight size={11} />
            )
          ) : (
            <span className="tree-spacer" />
          )}
          {entry.directory ? <Folder size={14} /> : <File size={14} />}
          <span>{entry.name}</span>
          {loading.has(entry.path) && <i className="loading-dot" />}
        </button>
        {entry.directory &&
          expanded.has(entry.path) &&
          rows(entry.path, depth + 1)}
      </div>
    ));
  return (
    <div className="project-explorer">
      <div className="explorer-project">
        <FolderOpen size={14} />
        <span title={project?.directory}>
          {project?.name ?? t('未打开项目')}
        </span>
        <button
          className="icon-button"
          title={t('刷新文件树')}
          aria-label={t('刷新项目文件')}
          disabled={!desktop || !project || loading.size > 0}
          onClick={() => void read('', 'list')}
        >
          <RefreshCw size={13} />
        </button>
      </div>
      <div className="explorer-tree">
        {project ? (
          rows('', 0)
        ) : (
          <div className="empty-caption">{t('选择一个项目')}</div>
        )}
        {loading.has('') && <div className="empty-caption">{t('读取中…')}</div>}
      </div>
      {error && (
        <div className="explorer-error" role="alert" title={error}>
          {t('无法读取文件')}{' '}
          <details>
            <summary>{t('详情')}</summary>
            {error}
          </details>
        </div>
      )}
    </div>
  );
}
export function FileDocument({ file }: { file?: PreviewDocument }) {
  if (!file)
    return (
      <div className="quiet-empty">
        {t('文件预览已关闭，请从文件树重新打开。')}
      </div>
    );
  const lines = file.content.split('\n');
  return (
    <div className="code-preview">
      <div className="code-path">
        {file.path}
        <span>{t('只读')}</span>
      </div>
      <div className="code-scroll">
        <div className="line-numbers" aria-hidden="true">
          {lines.map((_, i) => (
            <div key={i}>{i + 1}</div>
          ))}
        </div>
        <pre>{file.content}</pre>
      </div>
    </div>
  );
}
