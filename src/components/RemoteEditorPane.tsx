import { useEffect, useRef, useState } from 'react';
import {
  Save,
  SaveAll,
  ExternalLink,
  PanelRight,
  Maximize2,
  FolderSearch,
  SquareTerminal,
  Copy,
  X,
  FileCode2,
  Download,
  RefreshCw,
} from 'lucide-react';
import { invalidateDirectoryHost } from '../lib/sftp-files';
import { backend, type Host, type RemoteDocument } from '../lib/backend';
import {
  documentId,
  useRemoteDocuments,
  useRemoteEditors,
  releaseUnusedDocuments,
  type RemoteRef,
} from '../lib/remote-documents';
import {
  monaco,
  documentModel,
  editorViews,
  synchronizeModel,
  languageFor,
} from '../lib/monaco-models';
import { Modal } from './Modal';
import { Button } from './ui/button';
import { usePreferences } from '../lib/ui-store';
export default function RemoteEditorPane({
  groupId,
  mode,
  visible,
  hosts,
  onMove,
  onClose,
  onReveal,
  onTerminal,
}: {
  groupId: string;
  mode: 'right' | 'tab';
  visible: boolean;
  hosts: Host[];
  onMove: () => void;
  onClose: () => void;
  onReveal: (file: RemoteRef) => void;
  onTerminal: (file: RemoteRef) => void;
}) {
  const editors = useRemoteEditors(),
    documents = useRemoteDocuments(),
    prefs = usePreferences();
  const group = editors.groups[groupId],
    id = group?.active,
    doc = id ? documents.files[id] : undefined;
  const container = useRef<HTMLDivElement>(null),
    root = useRef<HTMLElement>(null),
    view = useRef<monaco.editor.IStandaloneCodeEditor | undefined>(undefined);
  const [closing, setClosing] = useState<string>(),
    [asPath, setAsPath] = useState<string>(),
    [asConflict, setAsConflict] = useState<{
      path: string;
      remote: RemoteDocument | null;
    }>(),
    [overwrite, setOverwrite] = useState(false),
    [diff, setDiff] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [download, setDownload] = useState<string>();
  useEffect(() => {
    if (!group || !visible) return;
    for (const file of group.files) void documents.open(file);
  }, [group, visible]);
  useEffect(() => {
    if (!container.current || !doc?.snapshot || !visible) return;
    const model = documentModel(doc);
    synchronizeModel(doc);
    const editor = monaco.editor.create(container.current, {
      model,
      theme: 'rovide',
      fontSize: 13,
      fontFamily: prefs.fontFamily,
      automaticLayout: false,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      padding: { top: 10, bottom: 10 },
      tabSize: 2,
      insertSpaces: true,
      renderLineHighlight: 'gutter',
      smoothScrolling: true,
      bracketPairColorization: { enabled: true },
      folding: true,
      links: false,
      wordWrap: 'off',
      unicodeHighlight: { ambiguousCharacters: false },
      maxTokenizationLineLength: 10000,
      stopRenderingLineAfter: 10000,
    });
    view.current = editor;
    const key = groupId + ':' + doc.id;
    const state = editorViews.get(key);
    if (state) editor.restoreViewState(state);
    editor.addCommand(
      monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS,
      () => void useRemoteDocuments.getState().save(doc.id),
    );
    editor.addCommand(
      monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyS,
      () => setAsPath(doc.path),
    );
    const observer = new ResizeObserver(() => editor.layout());
    observer.observe(container.current);
    editor.layout();
    return () => {
      editorViews.set(key, editor.saveViewState());
      observer.disconnect();
      editor.dispose();
      view.current = undefined;
    };
  }, [id, !!doc?.snapshot, visible, groupId, prefs.fontFamily]);
  useEffect(() => {
    if (doc?.snapshot) synchronizeModel(doc);
  }, [doc?.content, doc?.snapshot]);
  useEffect(() => {
    setDiff(false);
    setMessage('');
    setOverwrite(false);
    setAsPath(undefined);
    setAsConflict(undefined);
  }, [id]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        !visible ||
        !id ||
        !doc?.snapshot ||
        !root.current?.contains(document.activeElement)
      )
        return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        e.stopPropagation();
        if (e.shiftKey) setAsPath(doc.path);
        else void documents.save(id);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [visible, id, doc]);
  useEffect(() => {
    view.current?.updateOptions({ readOnly: doc?.status === 'loading' });
  }, [doc?.status]);
  const remove = (key: string) => {
    editors.remove(groupId, key);
    releaseUnusedDocuments();
    setClosing(undefined);
  };
  const requestClose = (key: string) => {
    const d = documents.files[key];
    if (d?.dirty || d?.status === 'saving') setClosing(key);
    else remove(key);
  };
  const saveAs = async (expected?: RemoteDocument | null) => {
    if (!doc || !asPath?.startsWith('/') || busy) return;
    const target = { hostId: doc.hostId, path: asPath },
      key = documentId(target);
    if (key === doc.id) {
      setAsPath(undefined);
      await documents.save(doc.id);
      return;
    }
    if (documents.files[key]?.dirty) {
      setMessage('目标文件在另一个编辑器中有未保存修改，请先处理。');
      return;
    }
    setBusy(true);
    setMessage('');
    const content = doc.content;
    try {
      const result = await backend.saveRemote(
        doc.hostId,
        asPath,
        content,
        doc.snapshot?.bom ?? false,
        expected?.version ?? null,
        expected?.canonicalPath ?? null,
      );
      if (result.status === 'conflict') {
        setAsConflict({ path: asPath, remote: result.remote });
        setMessage(result.reason);
        return;
      }
      invalidateDirectoryHost(doc.hostId);
      if (typeof window !== 'undefined')
        window.dispatchEvent(
          new CustomEvent('rovide:remote-file-saved', { detail: target }),
        );
      documents.adopt(
        target,
        result.document,
        !result.atomic
          ? '已保存 · 非原子重命名（新文件）'
          : !result.durable
            ? '已原子替换；服务器未提供 fsync 确认'
            : '已保存',
      );
      editors.open(groupId, target);
      setAsPath(undefined);
      setAsConflict(undefined);
    } catch (e) {
      setMessage(String(e));
    } finally {
      setBusy(false);
    }
  };
  const vscode = () => {
    if (doc)
      void backend
        .openVSCode(doc.hostId, doc.path)
        .catch((e) => setMessage(String(e)));
  };
  const closeDoc = closing ? documents.files[closing] : undefined;
  return (
    <section className="remote-editor" ref={root} aria-label="远程文件编辑器">
      <header className="remote-editor-heading">
        <FileCode2 size={14} />
        <span>{hosts.find((h) => h.id === doc?.hostId)?.name ?? 'Editor'}</span>
        <button
          className="icon-button"
          title="保存"
          aria-label="保存远程文件"
          disabled={!doc?.snapshot || doc.status === 'saving'}
          onClick={() => id && void documents.save(id)}
        >
          <Save size={14} />
        </button>
        <button
          className="icon-button"
          title="另存为"
          disabled={!doc?.snapshot}
          onClick={() => setAsPath(doc!.path)}
        >
          <SaveAll size={14} />
        </button>
        <button
          className="icon-button"
          title="在 SFTP 中定位"
          disabled={!doc}
          onClick={() => doc && onReveal(doc)}
        >
          <FolderSearch size={14} />
        </button>
        <button
          className="icon-button"
          title="在文件目录新建终端"
          disabled={!doc}
          onClick={() => doc && onTerminal(doc)}
        >
          <SquareTerminal size={14} />
        </button>
        <button
          className="icon-button"
          title="复制绝对路径"
          disabled={!doc}
          onClick={() =>
            doc &&
            void navigator.clipboard
              .writeText(doc.path)
              .catch((e) => setMessage(String(e)))
          }
        >
          <Copy size={14} />
        </button>
        <button
          className="icon-button"
          title="在 VS Code 中打开"
          disabled={!doc}
          onClick={vscode}
        >
          <ExternalLink size={14} />
        </button>
        <button
          className="icon-button"
          title={mode === 'right' ? '移到独立 Editor 标签' : '移到终端右侧'}
          aria-label="切换编辑器布局"
          onClick={onMove}
        >
          {mode === 'right' ? (
            <Maximize2 size={14} />
          ) : (
            <PanelRight size={14} />
          )}
        </button>
        <button
          className="icon-button"
          aria-label="关闭编辑器"
          onClick={onClose}
        >
          <X size={14} />
        </button>
      </header>
      <div className="remote-file-tabs" role="tablist" aria-label="编辑文件">
        {group?.files.map((file) => {
          const key = documentId(file),
            d = documents.files[key];
          return (
            <div
              className={'remote-file-tab ' + (key === id ? 'active' : '')}
              key={key}
            >
              <button
                role="tab"
                aria-selected={key === id}
                title={file.hostId + ' · ' + file.path}
                onClick={() => editors.select(groupId, key)}
              >
                {file.path.split('/').at(-1)}
                {d?.dirty && <i aria-label="未保存" />}
              </button>
              <button
                className="icon-button"
                aria-label={'关闭 ' + file.path.split('/').at(-1)}
                onClick={() => requestClose(key)}
              >
                <X size={12} />
              </button>
            </div>
          );
        })}
      </div>
      {doc?.conflict && (
        <div className="remote-conflict" role="alert">
          <span>
            {doc.conflict.remote ? '远程文件已修改' : '远程文件已删除'}
          </span>
          <button onClick={() => setClosing('reload:' + doc.id)}>
            重新加载
          </button>
          <button
            disabled={!doc.conflict.remote}
            onClick={() => setDiff(!diff)}
          >
            {diff ? '返回编辑' : '查看 Diff'}
          </button>
          <button onClick={() => setOverwrite(true)}>确认覆盖…</button>
        </div>
      )}
      {doc?.error && (
        <div className="remote-editor-error" role="alert">
          <span>{doc.error}</span>
          <button
            onClick={() =>
              doc.snapshot
                ? void documents.save(doc.id)
                : void documents.reload(doc.id)
            }
          >
            重试
          </button>
          {!doc.snapshot && (
            <>
              <button onClick={vscode}>VS Code</button>
              <button onClick={() => setDownload('')}>下载</button>
            </>
          )}
        </div>
      )}
      {message && (
        <div className="remote-editor-error" role="alert">
          <span>{message}</span>
          <button onClick={() => setMessage('')}>关闭</button>
        </div>
      )}
      <div className="remote-editor-body">
        {!group?.files.length ? (
          <div className="quiet-empty">从 SFTP 打开文件</div>
        ) : doc?.status === 'loading' && !doc.snapshot ? (
          <div className="quiet-empty" role="status">
            <RefreshCw className="spin" size={16} /> 正在读取远程文件…
          </div>
        ) : doc?.image ? (
          <div className="remote-image-preview">
            <img src={doc.image} alt={doc.path.split('/').at(-1)} />
          </div>
        ) : !doc?.snapshot ? (
          <div className="quiet-empty">
            此文件尚未载入，可重试或下载后查看。
          </div>
        ) : (
          <>
            <div
              className="monaco-container"
              ref={container}
              style={{ visibility: diff ? 'hidden' : 'visible' }}
            />
            {diff && doc.conflict?.remote && (
              <RemoteDiff document={doc} remote={doc.conflict.remote} />
            )}
          </>
        )}
      </div>
      {doc && (
        <footer className="remote-editor-status">
          <span title={doc.path}>{doc.path}</span>
          <span title={doc.savedNote}>
            {doc.status === 'saving'
              ? '保存中…'
              : doc.status === 'conflict'
                ? '保存冲突'
                : doc.dirty
                  ? '未保存'
                  : doc.status === 'saved'
                    ? doc.savedNote?.includes('非原子')
                      ? '已保存 · 非原子重命名'
                      : '已保存'
                    : doc.snapshot
                      ? 'UTF-8'
                      : ''}
          </span>
        </footer>
      )}
      <Modal
        title="未保存的修改"
        description={closeDoc?.path ?? ''}
        open={!!closing && !closing.startsWith('reload:')}
        onClose={() => setClosing(undefined)}
      >
        <div className="dialog-actions">
          <Button variant="ghost" onClick={() => setClosing(undefined)}>
            取消
          </Button>
          <Button
            variant="outline"
            disabled={closeDoc?.status === 'saving'}
            onClick={() => remove(closing!)}
          >
            放弃
          </Button>
          <Button
            disabled={closeDoc?.status === 'saving'}
            onClick={async () => {
              if (
                (await documents.save(closing!)) &&
                !useRemoteDocuments.getState().files[closing!]?.dirty
              )
                remove(closing!);
            }}
          >
            保存并关闭
          </Button>
        </div>
        {closeDoc?.error && <p className="inline-error">{closeDoc.error}</p>}
        {closeDoc?.conflict && (
          <p className="inline-error">
            远程文件有冲突，请取消后在编辑器中处理。
          </p>
        )}
      </Modal>
      <Modal
        title="重新加载远程文件？"
        description="未保存修改将被丢弃。"
        open={!!closing?.startsWith('reload:')}
        onClose={() => setClosing(undefined)}
      >
        <div className="dialog-actions">
          <Button variant="ghost" onClick={() => setClosing(undefined)}>
            取消
          </Button>
          <Button
            onClick={() => {
              if (doc) void documents.reload(doc.id);
              setClosing(undefined);
              setDiff(false);
            }}
          >
            重新加载
          </Button>
        </div>
      </Modal>
      <Modal
        title={doc?.conflict?.remote ? '覆盖远程修改？' : '重新创建文件？'}
        description={doc?.path ?? ''}
        open={overwrite}
        onClose={() => setOverwrite(false)}
      >
        <p>以当前编辑内容替换已检测到的远程版本。</p>
        <div className="dialog-actions">
          <Button variant="ghost" onClick={() => setOverwrite(false)}>
            取消
          </Button>
          <Button
            onClick={() => {
              setOverwrite(false);
              if (doc)
                void documents.save(doc.id, doc.conflict?.remote ?? null);
            }}
          >
            覆盖并保存
          </Button>
        </div>
      </Modal>
      <Modal
        title="另存为"
        description="远程绝对路径"
        open={asPath !== undefined}
        onClose={() => {
          if (!busy) {
            setAsPath(undefined);
            setAsConflict(undefined);
          }
        }}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void saveAs();
          }}
        >
          <input
            className="remote-save-path"
            aria-label="另存为路径"
            required
            value={asPath ?? ''}
            onChange={(e) => {
              setAsPath(e.target.value);
              setAsConflict(undefined);
            }}
            disabled={busy}
          />
          {message && <p className="inline-error">{message}</p>}
          <div className="dialog-actions">
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => setAsPath(undefined)}
            >
              取消
            </Button>
            {asConflict && (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => void saveAs(asConflict.remote)}
              >
                覆盖此远程版本
              </Button>
            )}
            <Button type="submit" disabled={busy || !asPath?.startsWith('/')}>
              {busy ? '保存中…' : '保存'}
            </Button>
          </div>
        </form>
      </Modal>
      <Modal
        title="下载文件"
        description={doc?.path ?? ''}
        open={download !== undefined}
        onClose={() => {
          if (!busy) setDownload(undefined);
        }}
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!doc || !download) return;
            setBusy(true);
            try {
              await backend.sftp(doc.hostId, 'download', doc.path, download);
              setDownload(undefined);
              setMessage('下载完成');
            } catch (error) {
              setMessage(String(error));
            } finally {
              setBusy(false);
            }
          }}
        >
          <input
            className="remote-save-path"
            aria-label="下载本地绝对路径"
            placeholder="本地文件绝对路径"
            required
            value={download ?? ''}
            onChange={(e) => setDownload(e.target.value)}
          />
          {message && <p>{message}</p>}
          <div className="dialog-actions">
            <Button type="submit" disabled={busy || !download}>
              <Download size={13} />
              下载
            </Button>
          </div>
        </form>
      </Modal>
    </section>
  );
}
function RemoteDiff({
  document,
  remote,
}: {
  document: Parameters<typeof documentModel>[0];
  remote: RemoteDocument;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const original = monaco.editor.createModel(
        remote.content,
        languageFor(remote.path),
      ),
      modified = documentModel(document);
    const editor = monaco.editor.createDiffEditor(ref.current, {
      theme: 'rovide',
      readOnly: true,
      originalEditable: false,
      automaticLayout: true,
      minimap: { enabled: false },
      renderSideBySide: true,
      scrollBeyondLastLine: false,
    });
    editor.setModel({ original, modified });
    return () => {
      editor.dispose();
      original.dispose();
    };
  }, [document.id, remote]);
  return (
    <div className="monaco-diff" aria-label="远程与本地修改 Diff">
      <div className="remote-diff-heading">
        <span>远程版本</span>
        <span>本地修改</span>
      </div>
      <div ref={ref} className="remote-diff-surface" />
    </div>
  );
}
