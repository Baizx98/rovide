import { useEffect, useState, useRef } from 'react';
import {
  Folder,
  FileText,
  ArrowUp,
  RefreshCw,
  FolderOpen,
  KeyRound,
  UploadCloud,
  ClipboardPaste,
  ArrowDown,
  Monitor,
  Server,
  X,
  Download,
  ShieldCheck,
} from 'lucide-react';
import { backend, call, desktop } from '../src/lib/backend';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { request } from '../mobile/bridge';
import {
  phone,
  hosts,
  prefs,
  inventory,
  update,
  warn,
  message,
  localHome,
  type Route,
} from './core';
import { version } from '../package.json';

type Item = { path: string; name: string; directory: boolean };
export function LocalTree({
  preview,
}: {
  preview: (data: { path: string; content: string }) => void;
}) {
  const [root, setRoot] = useState(
    () => localStorage.getItem('local-root') || prefs.home || localHome,
  );
  const [path, setPath] = useState(''),
    [entries, set] = useState<Item[]>(),
    [err, error] = useState(''),
    [rev, refresh] = useState(0);
  const home = root || prefs.home || localHome;
  useEffect(() => {
    if (!home) return;
    let live = true;
    error('');
    set(undefined);
    backend
      .readProject(undefined, home, path, 'list', 'local')
      .then((x) => {
        if (live) set(x.entries || []);
      })
      .catch((e) => {
        if (live) error(message(e));
      });
    return () => {
      live = false;
    };
  }, [home, path, rev]);
  async function choose() {
    try {
      const dir = await backend.pickTerminalFolder();
      if (dir) {
        localStorage.setItem('local-root', dir);
        setRoot(dir);
        setPath('');
      }
    } catch (e) {
      warn(e);
    }
  }
  async function read(x: Item) {
    if (x.directory) return setPath(x.path);
    try {
      const result = await backend.readProject(
        undefined,
        home,
        x.path,
        'read',
        'local',
      );
      preview({ path: x.path, content: result.content || '' });
    } catch (e) {
      warn(e);
    }
  }
  return (
    <div className="local32">
      <div className="row">
        <button
          title="返回上级目录"
          disabled={!path}
          onClick={() => setPath(path.split('/').slice(0, -1).join('/'))}
        >
          <ArrowUp />
        </button>
        <button className="grow" title={home + ' / ' + path} onClick={choose}>
          <FolderOpen />
          <span>
            {(path || home || '选择目录').split(/[\\/]/).filter(Boolean).pop()}
          </span>
        </button>
        <button title="刷新本地目录" onClick={() => refresh(rev + 1)}>
          <RefreshCw />
        </button>
      </div>
      {err ? (
        <small className="warn">{err}</small>
      ) : entries?.length ? (
        entries.map((x) => (
          <button key={x.path} title={x.name} onClick={() => read(x)}>
            {x.directory ? <Folder className="purple" /> : <FileText />}
            <span>{x.name}</span>
          </button>
        ))
      ) : (
        <small>
          {!home ? '请选择本地目录' : entries ? '目录为空' : '正在读取…'}
        </small>
      )}
    </div>
  );
}
export function PathMap({
  line,
  remove,
}: {
  line: Route;
  remove?: (id: string) => void;
}) {
  return (
    <div className="path32">
      <div>
        <Monitor />
        <span>本机</span>
      </div>
      {line.jumpHosts.map((id) => {
        const h = hosts.find((x) => x.id === id);
        return (
          <div key={id}>
            <ArrowDown />
            <span className="grow">
              {h?.name || '跳板不可用'}
              <small>{h?.target} · 跳板</small>
            </span>
            {remove && (
              <button title="移除此跳板" onClick={() => remove(id)}>
                <X />
              </button>
            )}
          </div>
        );
      })}
      <div>
        <Server />
        <span>
          {line.target || '目标主机'}
          <small>
            {line.name || 'SSH'} · 端口 {line.port || 22}
          </small>
        </span>
      </div>
    </div>
  );
}
export function ImportKeys() {
  const [alias, name] = useState(''),
    [path, file] = useState(''),
    [text, paste] = useState(''),
    [mode, choose] = useState('文件'),
    [busy, wait] = useState(false),
    [hover, over] = useState(false),
    [error, fail] = useState('');
  const zone = useRef<HTMLButtonElement>(null);
  function select(p: string) {
    fail('');
    file(p);
    name(
      (v) =>
        v ||
        p
          .split(/[\\/]/)
          .pop()
          ?.replace(/\.(pem|key)$/i, '') ||
        '',
    );
  }
  useEffect(() => {
    if (!desktop || mode !== '文件') return;
    const stop = getCurrentWebview().onDragDropEvent(({ payload: e }) => {
      if (e.type === 'leave') {
        over(false);
        return;
      }
      const box = zone.current?.getBoundingClientRect();
      if (!box) return;
      const x = e.position.x / devicePixelRatio,
        y = e.position.y / devicePixelRatio;
      const inside =
        x >= box.left && y >= box.top && x <= box.right && y <= box.bottom;
      over(e.type !== 'drop' && inside);
      if (e.type === 'drop' && inside) {
        if (e.paths.length !== 1) return fail('一次请选择一份私钥');
        select(e.paths[0]);
      }
    });
    return () => {
      void stop.then((off) => off()).catch(() => {});
    };
  }, [mode]);
  async function run() {
    wait(true);
    fail('');
    try {
      if (mode === '生成') await backend.createVaultKey(alias, 'ed25519');
      else if (mode === '粘贴') {
        if (!text.includes('PRIVATE KEY-----'))
          throw Error('请粘贴完整的私钥内容，包括首尾标记。');
        if (phone) await request('importText', { name: alias, text });
        else await backend.importKeyText(text, alias);
      } else if (phone) await request('importKey', { name: alias });
      else await backend.registerPrivateKey(path, alias);
      paste('');
      name('');
      file('');
      await inventory();
      update();
      warn('密钥已保存，可在主机设置中选择');
    } catch (e) {
      fail(message(e));
    } finally {
      wait(false);
    }
  }
  return (
    <section className="import32 stack">
      <div className="row spread">
        <b className="row">
          <KeyRound />
          添加密钥
        </b>
        <div className="switch32">
          {(phone ? ['文件', '粘贴'] : ['文件', '粘贴', '生成']).map((x) => (
            <button
              key={x}
              className={x === mode ? 'on' : ''}
              onClick={() => {
                choose(x);
                paste('');
                fail('');
              }}
            >
              {x}
            </button>
          ))}
        </div>
      </div>
      {mode === '文件' && !phone ? (
        <button
          ref={zone}
          className={'drop32 ' + (hover ? 'over' : '')}
          onClick={() =>
            backend
              .pickPrivateKey()
              .then((p) => p && select(p))
              .catch(warn)
          }
        >
          <UploadCloud />
          <b>{path ? path.split(/[\\/]/).pop() : '拖入私钥文件，或点击选择'}</b>
          <small>
            {path ? '点击重新选择文件' : 'OpenSSH / PEM · 保留原文件'}
          </small>
        </button>
      ) : mode === '粘贴' ? (
        <>
          <textarea
            spellCheck={false}
            autoComplete="off"
            className="keytext32"
            value={text}
            onChange={(e) => paste(e.target.value)}
            placeholder="粘贴完整私钥，内容将遮蔽显示"
          />
          <small className="row">
            <ClipboardPaste />
            仅在本机解析。请勿粘贴 .pub 公钥。
          </small>
        </>
      ) : (
        <small>
          {phone
            ? '输入别名后选择本机私钥文件'
            : '生成 Ed25519 密钥对。将下方公钥添加到目标主机。'}
        </small>
      )}
      <div className="row">
        <input
          className="grow"
          placeholder="密钥别名，例如 lab-laptop"
          value={alias}
          maxLength={40}
          onChange={(e) => name(e.target.value)}
        />
        <button
          className="pri"
          disabled={
            busy ||
            !alias.trim() ||
            (mode === '文件' && !phone && !path) ||
            (mode === '粘贴' && !text.trim())
          }
          onClick={run}
        >
          {busy
            ? '处理中…'
            : mode === '生成'
              ? '生成密钥'
              : phone && mode === '文件'
                ? '选择文件'
                : '导入密钥'}
        </button>
      </div>
      {error && <small className="warn">{error}</small>}
    </section>
  );
}
export function useRelease() {
  const [available, set] = useState(''),
    [notes, detail] = useState(''),
    [busy, wait] = useState(false),
    [msg, say] = useState(''),
    [enabled, auto] = useState(localStorage.getItem('update-check') !== 'off');
  async function run(install = false, silent = false) {
    if (!desktop || busy) return;
    wait(true);
    say(install ? '正在下载并验证更新签名…' : '正在检查更新…');
    try {
      const v = await call<{ version: string; notes?: string } | null>(
        'app_update',
        { install: install ? available : null },
      );
      set(v?.version || '');
      detail(v?.notes || '');
      say(v ? '有新版本可用' : '当前已是最新版本');
    } catch (e) {
      say(silent ? '暂时无法检查更新，请稍后重试' : message(e));
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    if (!desktop || !enabled) return;
    const timer = setTimeout(() => void run(false, true), 4000);
    return () => clearTimeout(timer);
  }, [enabled]);
  return {
    available,
    notes,
    busy,
    msg,
    enabled,
    run,
    toggle() {
      localStorage.setItem('update-check', enabled ? 'off' : 'on');
      auto(!enabled);
    },
  };
}
export function Release({
  state: s,
  dirty,
}: {
  state: ReturnType<typeof useRelease>;
  dirty: boolean;
}) {
  const [confirm, ask] = useState('');
  if (phone) return null;
  return (
    <section className="release32 stack">
      <div className="row">
        <ShieldCheck />
        <strong className="grow">Rovide {version}</strong>
        <button disabled={s.busy} className="border" onClick={() => s.run()}>
          检查更新
        </button>
      </div>
      <label className="row">
        <input type="checkbox" checked={s.enabled} onChange={s.toggle} />
        启动时检查 GitHub 稳定版
      </label>
      {s.msg && <small>{s.msg}</small>}
      {s.available && (
        <>
          <strong>v{s.available}</strong>
          <p>{s.notes}</p>
          <small>
            更新将退出应用。{dirty ? '请先保存文件并处理普通终端。' : ''}
            已分离的 tmux 会话会继续运行。
          </small>
          <button
            className="pri"
            disabled={s.busy}
            onClick={() =>
              confirm === s.available ? s.run(true) : ask(s.available)
            }
          >
            <Download />
            {confirm === s.available ? '确认退出并安装' : '下载并更新'}
          </button>
        </>
      )}
    </section>
  );
}
