import { useEffect, useRef, useState } from 'react';
import {
  X,
  ArrowUp,
  Download,
  File,
  Folder,
  FolderPlus,
  Link2,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { backend, desktop, type Host, type SftpResult } from '../lib/backend';
import { useVaultData, usePreferences } from '../lib/ui-store';
import { Modal } from './Modal';
import { Button } from './ui/button';
import { Select } from './ui/Select';
export function SftpExplorer({
  onClose,
  hosts,
  hostId,
  onHost,
  follow,
  onFollow,
  visible,
  cwd,
  terminalId,
  focusRevision = 0,
}: {
  onClose?: () => void;
  hosts: Host[];
  hostId?: string;
  onHost: (id: string) => void;
  follow: boolean;
  onFollow: () => void;
  visible: boolean;
  cwd?: string;
  terminalId?: string;
  focusRevision?: number;
}) {
  const preferences = usePreferences();
  const [cache, setCache] = useState<Record<string, SftpResult>>({}),
    [input, setInput] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [selected, setSelected] = useState<string>('');
  const [preview, setPreview] = useState<{
      path: string;
      content: string;
    } | null>(null),
    [transfer, setTransfer] = useState<'upload' | 'download' | 'mkdir' | null>(
      null,
    ),
    [local, setLocal] = useState(''),
    [remote, setRemote] = useState(''),
    [notice, setNotice] = useState('');
  const generation = useRef(0);
  const current = hostId ? cache[hostId] : undefined;
  const load = async (path: string) => {
    if (!hostId || !desktop) return;
    const owner = hostId,
      token = ++generation.current;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await backend.sftp(owner, 'list', path);
      if (token !== generation.current) return;
      setCache((s) => ({ ...s, [owner]: result }));
      setInput(result.path);
      setSelected('');
      useVaultData.getState().log({
        category: 'sftp',
        target: owner,
        event: 'list',
        directory: result.path,
        detail: result.entries.length + ' entries',
      });
    } catch (e) {
      if (token === generation.current) setError(String(e));
      useVaultData
        .getState()
        .log({ category: 'sftp', target: owner, event: 'error' });
    } finally {
      if (token === generation.current) setBusy(false);
    }
  };
  useEffect(() => {
    generation.current++;
    setBusy(false);
    setError('');
    setNotice('');
    setSelected('');
    setPreview(null);
    setTransfer(null);
    if (visible && hostId) {
      setInput((follow && cwd) || cache[hostId]?.path || '.');
      if (follow && cwd && cache[hostId]?.path !== cwd) void load(cwd);
      else if (!cache[hostId]) void load('.');
    }
    return () => {
      generation.current++;
    };
  }, [hostId, visible, follow, cwd, terminalId, focusRevision]);
  const open = async (path: string) => {
    if (!hostId) return;
    const token = ++generation.current;
    setBusy(true);
    setError('');
    try {
      const result = await backend.sftp(hostId, 'read', path);
      if (token === generation.current)
        setPreview({ path, content: result.content ?? '' });
    } catch (e) {
      if (token === generation.current) setError(String(e));
    } finally {
      if (token === generation.current) setBusy(false);
    }
  };
  const execute = async () => {
    if (!hostId || !transfer) return;
    const owner = hostId,
      token = ++generation.current,
      action = transfer;
    setBusy(true);
    setError('');
    try {
      const result = await backend.sftp(
        owner,
        action,
        remote,
        action === 'mkdir' ? undefined : local,
      );
      useVaultData.getState().log({
        category: 'sftp',
        target: owner,
        event: `${action} completed`,
        detail: `${result.bytes} bytes`,
        directory: remote,
      });
      if (token !== generation.current) return;
      setTransfer(null);
      setNotice(
        action === 'mkdir'
          ? '目录已创建'
          : `传输完成 · ${result.bytes.toLocaleString()} bytes`,
      );
      if (action !== 'download') {
        const listed = await backend.sftp(owner, 'list', current?.path ?? '.');
        if (token === generation.current)
          setCache((s) => ({ ...s, [owner]: listed }));
      }
    } catch (e) {
      useVaultData
        .getState()
        .log({ category: 'sftp', target: owner, event: `${action} failed` });
      if (token === generation.current) setError(String(e));
    } finally {
      if (token === generation.current) setBusy(false);
    }
  };
  const begin = (action: 'upload' | 'download' | 'mkdir') => {
    setTransfer(action);
    setLocal('');
    setRemote(
      action === 'download'
        ? selected
        : `${(current?.path ?? '').replace(/\/$/, '')}/`,
    );
    setError('');
  };
  return (
    <aside className="sftp-explorer">
      <header>
        <span>SFTP</span>
        <button
          className={`icon-button ${follow ? 'enabled' : ''}`}
          title="跟随终端焦点"
          aria-label="SFTP 跟随终端焦点"
          aria-pressed={follow}
          onClick={onFollow}
        >
          <Link2 size={14} />
        </button>
        <button
          className="icon-button"
          aria-label="刷新 SFTP"
          disabled={busy || !hostId || !desktop}
          onClick={() => void load(current?.path ?? '.')}
        >
          <RefreshCw size={13} />
        </button>
        {onClose && (
          <button
            className="icon-button"
            aria-label="关闭 SFTP"
            title="关闭 SFTP"
            onClick={onClose}
          >
            <X size={14} />
          </button>
        )}
      </header>
      <Select
        label="SFTP 连接"
        value={hostId ?? ''}
        onChange={onHost}
        options={hosts.map((h) => ({ value: h.id, label: h.name }))}
        placeholder="选择连接"
      />
      <div className="sftp-path">
        <button
          className="icon-button"
          title="上级目录"
          aria-label="SFTP 上级目录"
          disabled={busy || !current}
          onClick={() =>
            void load(current!.path.replace(/\/[^/]+\/?$/, '') || '/')
          }
        >
          <ArrowUp size={13} />
        </button>
        <input
          aria-label="SFTP 目录"
          value={input}
          disabled={!hostId}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void load(input);
          }}
        />
      </div>
      <div className="sftp-actions">
        <button
          title="上传文件"
          disabled={!desktop || busy || !current}
          onClick={() => begin('upload')}
        >
          <Upload size={13} />
          上传
        </button>
        <button
          title="下载所选文件"
          disabled={!desktop || busy || !selected}
          onClick={() => begin('download')}
        >
          <Download size={13} />
          下载
        </button>
        <button
          title="新建目录"
          aria-label="SFTP 新建目录"
          disabled={!desktop || busy || !current}
          onClick={() => begin('mkdir')}
        >
          <FolderPlus size={14} />
        </button>
      </div>
      <div className="sftp-entries">
        {current?.entries
          .filter((e) => preferences.sftpShowHidden || !e.name.startsWith('.'))
          .sort((a, b) =>
            preferences.sftpDirectoriesFirst
              ? Number(b.directory) - Number(a.directory) ||
                a.name.localeCompare(b.name)
              : a.name.localeCompare(b.name),
          )
          .map((entry) => (
            <button
              className={selected === entry.path ? 'selected' : ''}
              key={entry.path}
              title={entry.path}
              onClick={() =>
                entry.directory
                  ? void load(entry.path)
                  : setSelected(entry.path)
              }
              onDoubleClick={() =>
                entry.directory ? undefined : void open(entry.path)
              }
            >
              {entry.directory ? <Folder size={14} /> : <File size={14} />}
              <span>{entry.name}</span>
              {!entry.directory && (
                <small>
                  {entry.size < 1024
                    ? `${entry.size} B`
                    : `${(entry.size / 1024).toFixed(0)} K`}
                </small>
              )}
            </button>
          ))}
        {!hostId && <div className="empty-caption">从 Hosts 打开连接</div>}
        {busy && <div className="empty-caption">处理中…</div>}
      </div>
      {selected && (
        <button
          className="sftp-preview-action"
          disabled={busy}
          onClick={() => void open(selected)}
        >
          预览所选文件
        </button>
      )}
      {error && (
        <div className="sftp-error" role="alert">
          <span>{error}</span>
          <button aria-label="关闭错误提示" onClick={() => setError('')}>
            关闭
          </button>
          <button onClick={() => void load(current?.path ?? '.')}>重试</button>
        </div>
      )}
      {notice && <div className="sftp-notice">{notice}</div>}
      <Modal
        title={preview?.path.split('/').at(-1) ?? '文件预览'}
        description={preview?.path ?? ''}
        open={!!preview}
        onClose={() => setPreview(null)}
      >
        <pre className="sftp-file-preview">{preview?.content}</pre>
      </Modal>
      <Modal
        title={
          transfer === 'mkdir'
            ? '新建目录'
            : transfer === 'upload'
              ? '上传文件'
              : '下载文件'
        }
        description={
          transfer === 'mkdir' ? '' : '最多 64 MiB；目标文件必须不存在。'
        }
        open={!!transfer}
        onClose={() => {
          if (!busy) setTransfer(null);
        }}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void execute();
          }}
        >
          <label className="form-field">
            远程路径
            <input
              required
              disabled={busy}
              value={remote}
              onChange={(e) => setRemote(e.target.value)}
            />
          </label>
          {transfer !== 'mkdir' && (
            <label className="form-field">
              本地文件绝对路径
              <input
                required
                disabled={busy}
                value={local}
                onChange={(e) => setLocal(e.target.value)}
                placeholder="C:\Users\…\file"
              />
            </label>
          )}
          {error && <div className="inline-error">{error}</div>}
          <div className="dialog-actions">
            <Button disabled={busy} type="submit">
              {busy ? '传输中…' : '确认'}
            </Button>
          </div>
        </form>
      </Modal>
    </aside>
  );
}
