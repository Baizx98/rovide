import { t, ui } from '../lib/i18n';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  Download,
  File,
  FilePlus2,
  Folder,
  FolderPlus,
  Link2,
  RefreshCw,
  Upload,
  List,
  Table2,
  Eye,
  ArrowDownUp,
} from 'lucide-react';
import {
  backend,
  desktop,
  type Host,
  type SftpResult,
  type SftpEntry,
} from '../lib/backend';
import { usePreferences, useVaultData } from '../lib/ui-store';
import { Modal } from './Modal';
import { Button } from './ui/button';
import { Select } from './ui/Select';
import { navigateMenu } from './ui/keyboard-navigation';
import {
  permissions,
  fileSize,
  sortedEntries,
  parentPath,
  remoteJoin,
  directoryCache,
  cacheDirectory,
  invalidateDirectoryHost,
  type SftpSort,
} from '../lib/sftp-files';
export interface RemoteFileSelection {
  hostId: string;
  path: string;
  mode: 'right' | 'tab';
}
const columns: { key: SftpSort; label: string; width: number }[] = [
  { key: 'name', label: '名称', width: 220 },
  { key: 'size', label: '大小', width: 90 },
  { key: 'permissions', label: '权限', width: 104 },
  { key: 'owner', label: '所有者', width: 90 },
  { key: 'group', label: '所属组', width: 90 },
  { key: 'modified', label: '修改时间', width: 160 },
];
export function SftpExplorer({
  hosts,
  hostId,
  onHost,
  follow,
  onFollow,
  visible,
  cwd,
  terminalId,
  focusRevision = 0,
  onOpenFile,
  reveal,
  onOpenVSCode,
}: {
  hosts: Host[];
  hostId?: string;
  onHost: (id: string) => void;
  follow: boolean;
  onFollow: () => void;
  visible: boolean;
  cwd?: string;
  terminalId?: string;
  focusRevision?: number;
  onOpenFile?: (file: RemoteFileSelection) => void;
  reveal?: { hostId: string; path: string; revision: number };
  onOpenVSCode?: (hostId: string, path: string) => void;
}) {
  const prefs = usePreferences();
  const generation = useRef(0),
    contextRevision = useRef(0),
    lastPaths = useRef<Record<string, string>>({}),
    lastReveal = useRef<number | undefined>(undefined);
  const [current, setCurrent] = useState<SftpResult>(),
    [input, setInput] = useState(''),
    [error, setError] = useState(''),
    [operationError, setOperationError] = useState(''),
    [failedPath, setFailedPath] = useState<string>(),
    [listing, setListing] = useState(false),
    [picking, setPicking] = useState(false),
    [busy, setBusy] = useState(false),
    [selected, setSelected] = useState(''),
    [notice, setNotice] = useState('');
  const [details, setDetails] = useState(false),
    [sort, setSort] = useState<SftpSort>('name'),
    [descending, setDescending] = useState(false),
    [widths, setWidths] = useState(columns.map((c) => c.width)),
    [scroll, setScroll] = useState(0),
    [viewport, setViewport] = useState(400);
  const [menu, setMenu] = useState<{
      entry?: SftpEntry;
      x: number;
      y: number;
    }>(),
    [properties, setProperties] = useState<SftpEntry>(),
    [preview, setPreview] = useState<{ path: string; content: string }>();
  const [action, setAction] = useState<
      'upload' | 'download' | 'mkdir' | 'create' | 'rename' | 'remove'
    >(),
    [remote, setRemote] = useState(''),
    [sourcePath, setSourcePath] = useState(''),
    [local, setLocal] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const gridId = useId();
  const operationPending = useRef(false);
  const hostRef = useRef(hostId);
  hostRef.current = hostId;
  const load = async (path: string, force = false) => {
    if (!hostId || !desktop) return;
    const owner = hostId,
      token = ++generation.current;
    setError('');
    setFailedPath(undefined);
    setNotice('');
    setSelected('');
    setScroll(0);
    if (listRef.current) listRef.current.scrollTop = 0;
    const cached = directoryCache.get(JSON.stringify([owner, path]));
    if (cached) {
      setCurrent(cached.value);
      setInput(cached.value.path);
      if (!force && Date.now() - cached.at < 15000) {
        setListing(false);
        return;
      }
    }
    setListing(true);
    try {
      const result = await backend.sftp(owner, 'list', path);
      if (token !== generation.current) return;
      cacheDirectory(owner, path, result);
      cacheDirectory(owner, result.path, result);
      lastPaths.current[owner] = result.path;
      setCurrent(result);
      setInput(result.path);
      useVaultData.getState().log({
        category: 'sftp',
        target: owner,
        event: 'list',
        directory: result.path,
        detail: result.entries.length + ' entries',
      });
    } catch (e) {
      if (token === generation.current) {
        setError(String(e));
        setFailedPath(path);
        setInput(path);
      }
    } finally {
      if (token === generation.current) setListing(false);
    }
  };
  useEffect(() => {
    contextRevision.current++;
    generation.current++;
    setCurrent(undefined);
    setInput('');
    setSelected('');
    setAction(undefined);
    setProperties(undefined);
    setPreview(undefined);
    setMenu(undefined);
    setError('');
    setFailedPath(undefined);
    setListing(false);
    setNotice('');
    if (visible && hostId) {
      if (reveal?.hostId === hostId && reveal.revision !== lastReveal.current) {
        const request = load(parentPath(reveal.path));
        const token = generation.current;
        void request.then(() => {
          if (token === generation.current) {
            lastReveal.current = reveal.revision;
            setSelected(reveal.path);
          }
        });
      } else void load((follow && cwd) || lastPaths.current[hostId] || '.');
    }
    return () => {
      contextRevision.current++;
      generation.current++;
    };
  }, [hostId, visible, follow, cwd, terminalId, focusRevision, reveal]);
  useEffect(() => {
    const element = listRef.current;
    if (!element) return;
    const observer = new ResizeObserver(() =>
      setViewport(element.clientHeight),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const saved = (e: Event) => {
      const file = (e as CustomEvent<{ hostId: string; path: string }>).detail;
      if (
        visible &&
        file.hostId === hostId &&
        current?.path === parentPath(file.path)
      )
        void load(current.path, true);
    };
    window.addEventListener('rovide:remote-file-saved', saved);
    return () => window.removeEventListener('rovide:remote-file-saved', saved);
  }, [visible, hostId, current?.path]);
  const entries = useMemo(
    () =>
      sortedEntries(
        current?.entries ?? [],
        sort,
        descending,
        prefs.sftpShowHidden,
        prefs.sftpDirectoriesFirst,
      ),
    [
      current,
      sort,
      descending,
      prefs.sftpShowHidden,
      prefs.sftpDirectoriesFirst,
    ],
  );
  const rowHeight = details ? 30 : 34,
    start = Math.max(0, Math.floor(scroll / rowHeight) - 6),
    end = Math.min(
      entries.length,
      start + Math.ceil(viewport / rowHeight) + 14,
    );
  const open = async (entry: SftpEntry, mode: 'right' | 'tab' = 'right') => {
    if (entry.directory) {
      void load(entry.path);
      return;
    }
    if (!hostId) return;
    const owner = hostId;
    setError('');
    try {
      if (entry.symlink) {
        const stat = await backend.sftp(owner, 'stat', entry.path);
        if (hostRef.current !== owner) return;
        if (stat.entries[0]?.targetDirectory) {
          void load(entry.path);
          return;
        }
      }
      if (onOpenFile) {
        onOpenFile({ hostId: owner, path: entry.path, mode });
        return;
      }
      setBusy(true);
      const value = await backend.sftp(owner, 'read', entry.path);
      if (hostRef.current === owner)
        setPreview({ path: entry.path, content: value.content ?? '' });
    } catch (e) {
      if (hostRef.current === owner) setError(String(e));
    } finally {
      if (hostRef.current === owner) setBusy(false);
    }
  };
  const begin = (kind: NonNullable<typeof action>, entry?: SftpEntry) => {
    if (busy || listing || picking) return;
    setMenu(undefined);
    setAction(kind);
    setLocal('');
    setRemote(entry?.path ?? remoteJoin(current?.path ?? '', ''));
    setSourcePath(entry?.path ?? '');
    setOperationError('');
    setNotice('');
  };
  const execute = async () => {
    if (!hostId || !action || operationPending.current || picking) return;
    const owner = hostId,
      kind = action,
      operationContext = contextRevision.current,
      viewGeneration = generation.current;
    operationPending.current = true;
    setBusy(true);
    setOperationError('');
    try {
      if (kind === 'rename')
        await backend.sftp(owner, 'rename', sourcePath, undefined, remote);
      else
        await backend.sftp(
          owner,
          kind,
          remote,
          ['upload', 'download'].includes(kind) ? local : undefined,
        );
      invalidateDirectoryHost(owner);
      useVaultData.getState().log({
        category: 'sftp',
        target: owner,
        event: kind + ' completed',
        directory: remote,
      });
      if (contextRevision.current !== operationContext) return;
      setAction(undefined);
      if (kind !== 'download' && generation.current === viewGeneration)
        await load(current?.path ?? '.', true);
      if (contextRevision.current === operationContext) setNotice(t('完成'));
    } catch (e) {
      if (contextRevision.current === operationContext)
        setOperationError(String(e));
    } finally {
      operationPending.current = false;
      setBusy(false);
    }
  };
  const inspect = async (entry: SftpEntry) => {
    if (!hostId) return;
    const owner = hostId;
    setMenu(undefined);
    setProperties(entry);
    try {
      const result = await backend.sftp(owner, 'stat', entry.path);
      if (hostRef.current === owner) setProperties(result.entries[0]);
    } catch (e) {
      if (hostRef.current === owner) setError(String(e));
    }
  };
  const openMenu = (x: number, y: number, entry?: SftpEntry) => {
    if (entry) setSelected(entry.path);
    setMenu({
      entry,
      x: Math.max(4, Math.min(x, window.innerWidth - 224)),
      y: Math.max(4, Math.min(y, window.innerHeight - 330)),
    });
  };
  const context = (e: React.MouseEvent, entry?: SftpEntry) => {
    e.preventDefault();
    e.stopPropagation();
    listRef.current?.focus({ preventScroll: true });
    openMenu(e.clientX, e.clientY, entry);
  };
  useEffect(() => {
    if (menu)
      menuRef.current
        ?.querySelector<HTMLButtonElement>('button:not(:disabled)')
        ?.focus();
  }, [menu]);
  const dismissMenu = () => {
    setMenu(undefined);
    listRef.current?.focus({ preventScroll: true });
  };
  const selectedIndex = entries.findIndex((entry) => entry.path === selected);
  const chooseRow = (index: number) => {
    const entry = entries[index];
    const list = listRef.current;
    if (!entry || !list) return;
    setSelected(entry.path);
    const top = index * rowHeight;
    const header = details
      ? (list.querySelector('.sftp-table-heading')?.clientHeight ?? 0)
      : 0;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (top + rowHeight + header > list.scrollTop + list.clientHeight)
      list.scrollTop = top + rowHeight + header - list.clientHeight;
    setScroll(list.scrollTop);
  };
  const resize = (e: React.PointerEvent<HTMLElement>, index: number) => {
    e.preventDefault();
    e.stopPropagation();
    const initial = widths[index],
      x = e.clientX;
    e.currentTarget.setPointerCapture(e.pointerId);
    const target = e.currentTarget;
    const move = (next: PointerEvent) =>
      setWidths((s) =>
        s.map((v, i) =>
          i === index
            ? Math.max(70, Math.min(600, initial + next.clientX - x))
            : v,
        ),
      );
    const stop = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', stop);
      target.removeEventListener('lostpointercapture', stop);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', stop);
    target.addEventListener('lostpointercapture', stop);
  };
  const template = widths.map((n) => n + 'px').join(' '),
    chosen = current?.entries.find((e) => e.path === selected);
  return (
    <aside
      className={'sftp-explorer sftp-v2 ' + (details ? 'detailed' : 'compact')}
    >
      <header className="sftp-controls">
        <div className="sftp-connection">
          <Select
            label={t('SFTP 连接')}
            value={hostId ?? ''}
            onChange={onHost}
            options={hosts.map((h) => ({ value: h.id, label: h.name }))}
            placeholder={t('选择连接')}
          />
          <button
            className="icon-button sftp-follow"
            title={t('跟随终端焦点')}
            aria-label={t('SFTP 跟随终端焦点')}
            aria-pressed={follow}
            onClick={onFollow}
          >
            <Link2 size={14} />
            {ui('Follow', '跟随')}
          </button>
        </div>
        <div className="sftp-location">
          <button
            className="icon-button"
            title={t('上级目录')}
            aria-label={t('SFTP 上级目录')}
            disabled={busy || !current}
            onClick={() => void load(parentPath(current!.path))}
          >
            <ArrowUp size={14} />
          </button>
          <input
            aria-label={t('SFTP 目录')}
            title={input}
            placeholder={ui('Path', '路径')}
            value={input}
            disabled={!hostId}
            spellCheck={false}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void load(input);
            }}
          />
          <button
            className="icon-button"
            title={t('刷新')}
            aria-label={t('刷新 SFTP')}
            disabled={busy || listing || !hostId || !desktop}
            onClick={() => void load(current?.path ?? '.', true)}
          >
            <RefreshCw size={14} />
          </button>
        </div>
        <div className="sftp-toolbar">
          <div
            className="sftp-action-group"
            role="group"
            aria-label={ui('File operations', '文件操作')}
          >
            <button
              className="icon-button"
              title={t('上传文件')}
              disabled={!desktop || busy || listing || !current}
              onClick={() => begin('upload')}
            >
              <Upload size={14} />
            </button>
            <button
              className="icon-button"
              title={t('下载文件')}
              disabled={!chosen || chosen.directory || busy || listing}
              onClick={() => begin('download', chosen)}
            >
              <Download size={14} />
            </button>
            <button
              className="icon-button"
              title={t('新建文件')}
              disabled={!current || busy || listing}
              onClick={() => begin('create')}
            >
              <FilePlus2 size={14} />
            </button>
            <button
              className="icon-button"
              title={t('新建目录')}
              disabled={!current || busy || listing}
              onClick={() => begin('mkdir')}
            >
              <FolderPlus size={14} />
            </button>
          </div>
          <div
            className="sftp-action-group"
            role="group"
            aria-label={ui('Display options', '显示选项')}
          >
            <button
              className="icon-button"
              title={details ? t('紧凑视图') : t('详细视图')}
              aria-label={t('详细视图')}
              aria-pressed={details}
              onClick={() => setDetails(!details)}
            >
              {details ? <List size={14} /> : <Table2 size={14} />}
            </button>
            <button
              className="icon-button"
              title={t('隐藏文件')}
              aria-label={t('显示隐藏文件')}
              aria-pressed={prefs.sftpShowHidden}
              onClick={() =>
                prefs.set({ sftpShowHidden: !prefs.sftpShowHidden })
              }
            >
              <Eye size={14} />
            </button>
            <button
              className="icon-button"
              title={t('排序')}
              aria-label={t('SFTP 排序')}
              onClick={() => {
                setSort('name');
                setDescending(!descending);
              }}
            >
              <ArrowDownUp size={14} />
            </button>
          </div>
        </div>
      </header>
      <div
        ref={listRef}
        className="sftp-file-list"
        role="grid"
        aria-label={t('远程文件')}
        aria-busy={busy || listing}
        tabIndex={0}
        aria-activedescendant={
          selectedIndex >= start && selectedIndex < end
            ? gridId + '-' + selectedIndex
            : undefined
        }
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          const entry = entries[selectedIndex];
          const next = {
            ArrowDown: Math.min(entries.length - 1, selectedIndex + 1),
            ArrowUp:
              selectedIndex < 0
                ? entries.length - 1
                : Math.max(0, selectedIndex - 1),
            Home: 0,
            End: entries.length - 1,
          }[e.key];
          if (next !== undefined) {
            e.preventDefault();
            chooseRow(next);
          } else if (
            e.key === 'ContextMenu' ||
            (e.shiftKey && e.key === 'F10')
          ) {
            e.preventDefault();
            const anchor =
              document.getElementById(gridId + '-' + selectedIndex) ??
              e.currentTarget;
            const rect = anchor.getBoundingClientRect();
            openMenu(rect.left, rect.bottom, entry);
          } else if (entry && !busy && !listing) {
            if (e.key === 'Enter') void open(entry);
            if (e.key === 'F2') begin('rename', entry);
            if (e.key === 'Delete') begin('remove', entry);
          }
        }}
        aria-rowcount={entries.length + (details ? 1 : 0)}
        onContextMenu={(e) => context(e)}
        onScroll={(e) => setScroll(e.currentTarget.scrollTop)}
      >
        {details && (
          <div
            className="sftp-table-heading"
            role="row"
            style={{
              gridTemplateColumns: template,
              width: widths.reduce((a, b) => a + b, 0),
            }}
          >
            {columns.map((column, i) => (
              <div
                role="columnheader"
                aria-sort={
                  sort === column.key
                    ? descending
                      ? 'descending'
                      : 'ascending'
                    : 'none'
                }
                key={column.key}
              >
                <button
                  onClick={() => {
                    setDescending(sort === column.key ? !descending : false);
                    setSort(column.key);
                  }}
                >
                  {t(column.label)}
                  {sort === column.key ? (descending ? ' ↓' : ' ↑') : ''}
                </button>
                <span
                  className="sftp-column-resize"
                  onPointerDown={(e) => resize(e, i)}
                />
              </div>
            ))}
          </div>
        )}
        <div
          className="sftp-virtual-space"
          style={{
            height: entries.length * rowHeight,
            minWidth: details ? widths.reduce((a, b) => a + b, 0) : undefined,
          }}
        >
          <div style={{ transform: `translateY(${start * rowHeight}px)` }}>
            {entries.slice(start, end).map((entry, i) => (
              <div
                role="row"
                aria-rowindex={start + i + 1 + (details ? 1 : 0)}
                aria-selected={selected === entry.path}
                id={gridId + '-' + (start + i)}
                className={
                  'sftp-file-row ' + (selected === entry.path ? 'selected' : '')
                }
                style={{
                  height: rowHeight,
                  gridTemplateColumns: details ? template : undefined,
                }}
                key={entry.path}
                title={entry.path}
                onClick={() => {
                  listRef.current?.focus({ preventScroll: true });
                  setSelected(entry.path);
                }}
                onDoubleClick={() => void open(entry)}
                onContextMenu={(e) => context(e, entry)}
              >
                <span role="gridcell" className="sftp-file-name">
                  {entry.symlink ? (
                    <Link2 size={14} />
                  ) : entry.directory ? (
                    <Folder size={14} />
                  ) : (
                    <File size={14} />
                  )}
                  <span>{entry.name}</span>
                </span>
                {details ? (
                  <>
                    <span role="gridcell">
                      {entry.directory ? '—' : fileSize(entry.size)}
                    </span>
                    <span role="gridcell" className="sftp-permissions">
                      {permissions(entry.permissions)}
                    </span>
                    <span role="gridcell">
                      {entry.owner ?? entry.uid ?? '—'}
                    </span>
                    <span role="gridcell">
                      {entry.group ?? entry.gid ?? '—'}
                    </span>
                    <span role="gridcell">
                      {entry.modified
                        ? new Date(entry.modified * 1000).toLocaleString()
                        : '—'}
                    </span>
                  </>
                ) : (
                  <small>
                    {entry.symlink
                      ? '↗'
                      : entry.directory
                        ? ''
                        : fileSize(entry.size)}
                  </small>
                )}
              </div>
            ))}
          </div>
        </div>
        {!hostId && <div className="empty-caption">{t('选择 SSH 连接')}</div>}
        {current && !listing && !error && !entries.length && (
          <div className="empty-caption">{t('空目录')}</div>
        )}
      </div>
      {(listing || busy) && (
        <div className="sftp-notice" role="status">
          {busy ? t('处理中…') : t('加载中…')}
        </div>
      )}
      {error && (
        <div className="sftp-error" role="alert">
          <span>{error}</span>
          <button onClick={() => setError('')}>{t('关闭')}</button>
          {failedPath !== undefined && (
            <button
              disabled={listing}
              onClick={() => void load(failedPath, true)}
            >
              {t('重试')}
            </button>
          )}
        </div>
      )}
      {notice && (
        <div className="sftp-notice" role="status">
          {notice}
        </div>
      )}
      {menu && (
        <>
          <button
            className="menu-dismiss"
            aria-label={t('关闭文件菜单')}
            onClick={dismissMenu}
          />
          <div
            ref={menuRef}
            className="sftp-context-menu"
            role="menu"
            onKeyDown={(e) => navigateMenu(e, dismissMenu)}
            style={{ left: menu.x, top: menu.y }}
          >
            {menu.entry && (
              <>
                {!menu.entry.directory && (
                  <>
                    <button
                      role="menuitem"
                      onClick={() => {
                        dismissMenu();
                        void open(menu.entry!, 'right');
                      }}
                    >
                      {ui('Open', '打开')}
                    </button>
                  </>
                )}
                <details className="sftp-open-with">
                  <summary>{ui('Open with', '打开方式')}</summary>
                  {!menu.entry.directory && (
                    <button
                      role="menuitem"
                      disabled={!onOpenFile}
                      onClick={() => {
                        dismissMenu();
                        void open(menu.entry!, 'tab');
                      }}
                    >
                      {ui('Open in editor tab', '在编辑器标签页中打开')}
                    </button>
                  )}
                  {onOpenVSCode && (
                    <button
                      role="menuitem"
                      onClick={() => {
                        dismissMenu();
                        onOpenVSCode(hostId!, menu.entry!.path);
                      }}
                    >
                      VS Code
                    </button>
                  )}
                  <button
                    role="menuitem"
                    onClick={() => {
                      const entry = menu.entry!;
                      dismissMenu();
                      if (entry.directory) void load(entry.path);
                      else chooseRow(entries.indexOf(entry));
                    }}
                  >
                    {ui('Reveal in SFTP', '在 SFTP 中定位')}
                  </button>
                </details>
                <button
                  role="menuitem"
                  onClick={() => begin('rename', menu.entry)}
                >
                  {t('重命名')}
                </button>
                <button
                  role="menuitem"
                  disabled={menu.entry.directory}
                  onClick={() => begin('download', menu.entry)}
                >
                  {t('下载')}
                </button>
                <button
                  role="menuitem"
                  onClick={() => void inspect(menu.entry!)}
                >
                  {t('属性')}
                </button>
                <button
                  role="menuitem"
                  onClick={() => {
                    void navigator.clipboard
                      .writeText(menu.entry!.path)
                      .catch((e) => setError(String(e)));
                    dismissMenu();
                  }}
                >
                  {ui('Copy absolute path', '复制绝对路径')}
                </button>
                <button
                  role="menuitem"
                  onClick={() => begin('remove', menu.entry)}
                >
                  {t('删除')}
                </button>
              </>
            )}
            {!menu.entry && (
              <>
                <button role="menuitem" onClick={() => begin('create')}>
                  {t('新建文件')}
                </button>
                <button role="menuitem" onClick={() => begin('mkdir')}>
                  {t('新建目录')}
                </button>
                <button
                  role="menuitem"
                  onClick={() => {
                    dismissMenu();
                    void load(current?.path ?? '.', true);
                  }}
                >
                  {t('刷新')}
                </button>
              </>
            )}
          </div>
        </>
      )}
      <Modal
        title={t('属性')}
        description={properties?.path ?? ''}
        open={!!properties}
        onClose={() => setProperties(undefined)}
      >
        <dl className="sftp-properties">
          {properties &&
            Object.entries({
              名称: properties.name,
              类型: properties.fileType,
              大小: fileSize(properties.size),
              权限:
                permissions(properties.permissions) +
                ' (' +
                (properties.permissions & 0o7777).toString(8) +
                ')',
              所有者: properties.owner ?? properties.uid ?? '—',
              所属组: properties.group ?? properties.gid ?? '—',
              修改时间: properties.modified
                ? new Date(properties.modified * 1000).toLocaleString()
                : '—',
              ...(properties.symlink
                ? { 链接目标: properties.linkTarget ?? t('不可用') }
                : {}),
            }).map(([key, value]) => (
              <div key={key}>
                <dt>{t(key)}</dt>
                <dd>{value}</dd>
              </div>
            ))}
        </dl>
      </Modal>
      <Modal
        title={preview?.path.split('/').at(-1) ?? t('文件预览')}
        description={preview?.path ?? ''}
        open={!!preview}
        onClose={() => setPreview(undefined)}
      >
        <pre className="sftp-file-preview">{preview?.content}</pre>
      </Modal>
      <Modal
        title={
          action === 'remove'
            ? t('删除')
            : action === 'rename'
              ? t('重命名')
              : action === 'create'
                ? t('新建文件')
                : action === 'mkdir'
                  ? t('新建目录')
                  : action === 'upload'
                    ? t('上传')
                    : t('下载')
        }
        description={
          action === 'remove'
            ? t('删除文件或空目录，操作不可撤销。')
            : ['upload', 'download'].includes(action ?? '')
              ? t('最多 64 MiB，目标必须不存在。')
              : ''
        }
        open={!!action}
        onClose={() => {
          if (!busy && !picking) setAction(undefined);
        }}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void execute();
          }}
        >
          <label className="form-field">
            {t('远程路径')}
            <input
              required
              disabled={busy || action === 'remove'}
              value={remote}
              onChange={(e) => setRemote(e.target.value)}
            />
          </label>
          {['upload', 'download'].includes(action ?? '') && (
            <label className="form-field">
              {t('本地文件绝对路径')}
              <span className="sftp-local-path">
                <input
                  required
                  disabled={busy || picking}
                  value={local}
                  onChange={(e) => setLocal(e.target.value)}
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy || picking || !desktop}
                  onClick={async () => {
                    const pickerContext = contextRevision.current;
                    setPicking(true);
                    setOperationError('');
                    try {
                      const path = await backend.pickTransferPath(
                        action === 'download',
                      );
                      if (path && contextRevision.current === pickerContext)
                        setLocal(path);
                    } catch (e) {
                      if (contextRevision.current === pickerContext)
                        setOperationError(String(e));
                    } finally {
                      setPicking(false);
                    }
                  }}
                >
                  {ui('Browse…', '浏览…')}
                </Button>
              </span>
            </label>
          )}
          {operationError && (
            <div className="inline-error" role="alert">
              {operationError}
            </div>
          )}
          <div className="dialog-actions">
            <Button
              variant="ghost"
              disabled={busy || picking}
              onClick={() => setAction(undefined)}
            >
              {t('取消')}
            </Button>
            <Button type="submit" disabled={busy || picking}>
              {busy
                ? t('处理中…')
                : action === 'remove'
                  ? t('删除')
                  : t('确认')}
            </Button>
          </div>
        </form>
      </Modal>
    </aside>
  );
}
