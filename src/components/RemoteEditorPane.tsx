import { t, ui } from '../lib/i18n';
import { useEffect, useRef, useState } from 'react';
import {
  Save,
  Columns2,
  Maximize2,
  MoreHorizontal,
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
import { focusTab, navigateMenu } from './ui/keyboard-navigation';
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
  const fileDragStart = useRef<number | undefined>(undefined);
  const skipFileClick = useRef(false);
  const fileMenu = useRef<HTMLDivElement>(null);
  const fileMenuTrigger = useRef<HTMLButtonElement>(null);
  const [showFileMenu, setShowFileMenu] = useState(false);
  useEffect(() => {
    if (showFileMenu)
      fileMenu.current
        ?.querySelector<HTMLButtonElement>('button:not(:disabled)')
        ?.focus();
  }, [showFileMenu]);
  const closeFileMenu = () => {
    setShowFileMenu(false);
    fileMenuTrigger.current?.focus();
  };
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
    if (!useRemoteEditors.getState().groups[groupId]?.files.length) onClose();
    else
      requestAnimationFrame(() => {
        if (document.activeElement === document.body)
          root.current
            ?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
            ?.focus();
      });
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
      setMessage(t('目标文件在另一个编辑器中有未保存修改，请先处理。'));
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
          ? t('已保存 · 非原子重命名（新文件）')
          : !result.durable
            ? t('已原子替换；服务器未提供 fsync 确认')
            : t('已保存'),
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
    <section
      className="remote-editor"
      data-layout={mode}
      ref={root}
      aria-label={t('远程文件编辑器')}
    >
      <div className="remote-editor-chrome">
        <header className="remote-editor-heading">
          <FileCode2 size={14} />
          <span>
            {hosts.find((h) => h.id === doc?.hostId)?.name ??
              ui('Editor', '编辑器')}
          </span>
          <button
            className="icon-button"
            title={t('保存')}
            aria-label={t('保存远程文件')}
            disabled={!doc?.snapshot || doc.status === 'saving'}
            onClick={() => id && void documents.save(id)}
          >
            <Save size={14} />
          </button>
          <div
            className="remote-editor-more"
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget))
                setShowFileMenu(false);
            }}
          >
            <button
              ref={fileMenuTrigger}
              className="icon-button"
              title={ui('More editor actions', '更多编辑器操作')}
              aria-label={ui('More editor actions', '更多编辑器操作')}
              aria-haspopup="menu"
              aria-expanded={showFileMenu}
              disabled={!doc}
              onClick={() => setShowFileMenu(!showFileMenu)}
            >
              <MoreHorizontal size={16} />
            </button>
            {showFileMenu && doc && (
              <div
                ref={fileMenu}
                className="remote-editor-menu"
                role="menu"
                onKeyDown={(e) => navigateMenu(e, closeFileMenu)}
              >
                {[
                  {
                    label: t('另存为'),
                    disabled: !doc.snapshot,
                    run: () => setAsPath(doc.path),
                  },
                  { label: t('在 SFTP 中定位'), run: () => onReveal(doc) },
                  {
                    label: t('在文件目录新建终端'),
                    run: () => onTerminal(doc),
                  },
                  {
                    label: t('复制绝对路径'),
                    run: () =>
                      void navigator.clipboard
                        .writeText(doc.path)
                        .catch((e) => setMessage(String(e))),
                  },
                  { label: t('在 VS Code 中打开'), run: vscode },
                ].map(({ label, disabled, run }) => (
                  <button
                    key={label}
                    role="menuitem"
                    disabled={disabled}
                    onClick={() => {
                      closeFileMenu();
                      run();
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button
            className="icon-button"
            title={
              mode === 'right' ? t('移到独立 Editor 标签') : t('移到终端右侧')
            }
            aria-label={
              mode === 'right'
                ? ui('Open editor in top tab', '在顶部标签页打开编辑器')
                : ui('Dock editor beside terminal', '将编辑器停靠在终端旁')
            }
            onClick={onMove}
          >
            {mode === 'right' ? (
              <Maximize2 size={14} />
            ) : (
              <Columns2 size={14} />
            )}
          </button>
          <button
            className="icon-button"
            aria-label={t('关闭编辑器')}
            onClick={onClose}
          >
            <X size={14} />
          </button>
        </header>
        <div
          className="remote-file-tabs"
          role="tablist"
          aria-label={t('编辑文件')}
        >
          {group?.files.map((file) => {
            const key = documentId(file),
              d = documents.files[key];
            return (
              <div
                className={'remote-file-tab ' + (key === id ? 'active' : '')}
                key={key}
                data-editor-file={key}
              >
                <button
                  role="tab"
                  tabIndex={key === id ? 0 : -1}
                  aria-selected={key === id}
                  onKeyDown={focusTab}
                  title={file.hostId + ' · ' + file.path}
                  onPointerDown={(e) => {
                    if (!e.isPrimary || e.button !== 0) return;
                    skipFileClick.current = false;
                    fileDragStart.current = e.clientX;
                    e.currentTarget.setPointerCapture(e.pointerId);
                  }}
                  onPointerUp={(e) => {
                    const start = fileDragStart.current;
                    if (start === undefined || Math.abs(e.clientX - start) < 8)
                      return;
                    skipFileClick.current = true;
                    const target = document
                      .elementFromPoint(e.clientX, e.clientY)
                      ?.closest<HTMLElement>('[data-editor-file]');
                    const targetId = target?.dataset.editorFile;
                    if (
                      targetId &&
                      target?.parentElement ===
                        e.currentTarget.closest('[role="tablist"]')
                    )
                      editors.reorder(groupId, key, targetId);
                  }}
                  onLostPointerCapture={() => {
                    fileDragStart.current = undefined;
                  }}
                  onClick={(e) => {
                    if (!skipFileClick.current || e.detail === 0)
                      editors.select(groupId, key);
                    skipFileClick.current = false;
                  }}
                >
                  {file.path.split('/').at(-1)}
                  {d?.dirty && <i aria-label={t('未保存')} />}
                </button>
                <button
                  className="icon-button"
                  aria-label={t('关闭 {0}', file.path.split('/').at(-1))}
                  onClick={() => requestClose(key)}
                >
                  <X size={12} />
                </button>
              </div>
            );
          })}
        </div>
      </div>
      {doc?.conflict && (
        <div className="remote-conflict" role="alert">
          <span>
            {doc.conflict.remote ? t('远程文件已修改') : t('远程文件已删除')}
          </span>
          <button onClick={() => setClosing('reload:' + doc.id)}>
            {t('重新加载')}
          </button>
          <button
            disabled={!doc.conflict.remote}
            onClick={() => setDiff(!diff)}
          >
            {diff ? t('返回编辑') : t('查看 Diff')}
          </button>
          <button onClick={() => setOverwrite(true)}>{t('确认覆盖…')}</button>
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
            {t('重试')}
          </button>
          {!doc.snapshot && (
            <>
              <button onClick={vscode}>VS Code</button>
              <button onClick={() => setDownload('')}>{t('下载')}</button>
            </>
          )}
        </div>
      )}
      {message && (
        <div className="remote-editor-error" role="alert">
          <span>{message}</span>
          <button onClick={() => setMessage('')}>{t('关闭')}</button>
        </div>
      )}
      <div className="remote-editor-body">
        {!group?.files.length ? (
          <div className="quiet-empty">{t('从 SFTP 打开文件')}</div>
        ) : doc?.status === 'loading' && !doc.snapshot ? (
          <div className="quiet-empty" role="status">
            <RefreshCw className="spin" size={16} /> {t('正在读取远程文件…')}
          </div>
        ) : doc?.image ? (
          <div className="remote-image-preview">
            <img src={doc.image} alt={doc.path.split('/').at(-1)} />
          </div>
        ) : !doc?.snapshot ? (
          <div className="quiet-empty">
            {t('此文件尚未载入，可重试或下载后查看。')}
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
              ? t('保存中…')
              : doc.status === 'conflict'
                ? t('保存冲突')
                : doc.dirty
                  ? t('未保存')
                  : doc.status === 'saved'
                    ? doc.savedNote?.includes(t('非原子'))
                      ? t('已保存 · 非原子重命名')
                      : t('已保存')
                    : doc.snapshot
                      ? 'UTF-8'
                      : ''}
          </span>
        </footer>
      )}
      <Modal
        title={t('未保存的修改')}
        description={closeDoc?.path ?? ''}
        open={!!closing && !closing.startsWith('reload:')}
        onClose={() => setClosing(undefined)}
      >
        <div className="dialog-actions">
          <Button variant="ghost" onClick={() => setClosing(undefined)}>
            {t('取消')}
          </Button>
          <Button
            variant="outline"
            disabled={closeDoc?.status === 'saving'}
            onClick={() => remove(closing!)}
          >
            {t('放弃')}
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
            {t('保存并关闭')}
          </Button>
        </div>
        {closeDoc?.error && <p className="inline-error">{closeDoc.error}</p>}
        {closeDoc?.conflict && (
          <p className="inline-error">
            {t('远程文件有冲突，请取消后在编辑器中处理。')}
          </p>
        )}
      </Modal>
      <Modal
        title={t('重新加载远程文件？')}
        description={t('未保存修改将被丢弃。')}
        open={!!closing?.startsWith('reload:')}
        onClose={() => setClosing(undefined)}
      >
        <div className="dialog-actions">
          <Button variant="ghost" onClick={() => setClosing(undefined)}>
            {t('取消')}
          </Button>
          <Button
            onClick={() => {
              if (doc) void documents.reload(doc.id);
              setClosing(undefined);
              setDiff(false);
            }}
          >
            {t('重新加载')}
          </Button>
        </div>
      </Modal>
      <Modal
        title={
          doc?.conflict?.remote ? t('覆盖远程修改？') : t('重新创建文件？')
        }
        description={doc?.path ?? ''}
        open={overwrite}
        onClose={() => setOverwrite(false)}
      >
        <p>{t('以当前编辑内容替换已检测到的远程版本。')}</p>
        <div className="dialog-actions">
          <Button variant="ghost" onClick={() => setOverwrite(false)}>
            {t('取消')}
          </Button>
          <Button
            onClick={() => {
              setOverwrite(false);
              if (doc)
                void documents.save(doc.id, doc.conflict?.remote ?? null);
            }}
          >
            {t('覆盖并保存')}
          </Button>
        </div>
      </Modal>
      <Modal
        title={t('另存为')}
        description={t('远程绝对路径')}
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
            aria-label={t('另存为路径')}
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
              {t('取消')}
            </Button>
            {asConflict && (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => void saveAs(asConflict.remote)}
              >
                {t('覆盖此远程版本')}
              </Button>
            )}
            <Button type="submit" disabled={busy || !asPath?.startsWith('/')}>
              {busy ? t('保存中…') : t('保存')}
            </Button>
          </div>
        </form>
      </Modal>
      <Modal
        title={t('下载文件')}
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
              setMessage(t('下载完成'));
            } catch (error) {
              setMessage(String(error));
            } finally {
              setBusy(false);
            }
          }}
        >
          <input
            className="remote-save-path"
            aria-label={t('下载本地绝对路径')}
            placeholder={t('本地文件绝对路径')}
            required
            value={download ?? ''}
            onChange={(e) => setDownload(e.target.value)}
          />
          {message && <p>{message}</p>}
          <div className="dialog-actions">
            <Button type="submit" disabled={busy || !download}>
              <Download size={13} />
              {t('下载')}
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
    <div className="monaco-diff" aria-label={t('远程与本地修改 Diff')}>
      <div className="remote-diff-heading">
        <span>{t('远程版本')}</span>
        <span>{t('本地修改')}</span>
      </div>
      <div ref={ref} className="remote-diff-surface" />
    </div>
  );
}
