import { useRef, useState } from 'react';
import { Copy, RefreshCw, X } from 'lucide-react';
import { backend, desktop } from '../lib/backend';
import { pasteSnippet, useTerminalStatus } from '../lib/terminal-runtime';
import { useVaultData } from '../lib/ui-store';
export function TerminalTools({
  hostId,
  terminalId,
  onClose,
}: {
  hostId?: string;
  terminalId?: string;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<'history' | 'snippets'>('snippets');
  const [history, setHistory] = useState<Record<string, string[]>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState<string>();
  const [notice, setNotice] = useState('');
  const request = useRef(0);
  const snippets = useVaultData((s) => s.snippets);
  const status = useTerminalStatus((s) =>
    terminalId ? s.sessions[terminalId]?.status : undefined,
  );
  const load = async () => {
    if (!hostId || !desktop) return;
    const owner = hostId,
      token = ++request.current;
    setLoading(owner);
    setErrors((s) => ({ ...s, [owner]: '' }));
    try {
      const home = await backend.sftp(owner, 'list', '.');
      const file = home.entries.some((e) => e.name === '.zsh_history')
        ? '.zsh_history'
        : '.bash_history';
      const result = await backend.sftp(
        owner,
        'read',
        `${home.path.replace(/\/$/, '')}/${file}`,
      );
      setHistory((s) => ({
        ...s,
        [owner]: (result.content ?? '')
          .split('\n')
          .filter((v) => v.trim() && !/^#\d+$/.test(v))
          .map((v) => v.replace(/^: \d+:\d+;/, ''))
          .reverse()
          .slice(0, 500),
      }));
    } catch (e) {
      setErrors((s) => ({ ...s, [owner]: String(e) }));
    } finally {
      if (token === request.current) setLoading(undefined);
    }
  };
  const insert = (text: string) => {
    try {
      if (!terminalId) throw Error('请选择运行中的终端');
      pasteSnippet(terminalId, text);
      setNotice('已插入终端');
    } catch (e) {
      setNotice(String(e));
    }
  };
  const items =
    tab === 'snippets'
      ? snippets.map((s) => ({ title: s.name, command: s.command }))
      : (hostId ? (history[hostId] ?? []) : []).map((command) => ({
          title: command,
          command,
        }));
  return (
    <aside className="terminal-tools-sidebar">
      <header>
        <strong>终端工具</strong>
        <button aria-label="关闭终端工具" onClick={onClose}>
          <X size={15} />
        </button>
      </header>
      <nav>
        <button
          className={tab === 'snippets' ? 'selected' : ''}
          onClick={() => setTab('snippets')}
        >
          Snippets
        </button>
        <button
          className={tab === 'history' ? 'selected' : ''}
          onClick={() => setTab('history')}
        >
          历史命令
        </button>
      </nav>
      {tab === 'history' && (
        <>
          <p className="form-note">
            按需读取当前主机的 .zsh_history 或
            .bash_history；未写入文件的命令不会显示。
          </p>
          <button
            className="history-refresh"
            disabled={!hostId || !!loading || !desktop}
            onClick={() => void load()}
          >
            <RefreshCw size={13} />
            {loading === hostId ? '读取中…' : '读取历史'}
          </button>
        </>
      )}
      <p className="form-note">插入不会补回车；多行片段可能直接执行。</p>
      <div className="terminal-tool-items">
        {items.map((item, index) => (
          <article key={index}>
            <strong title={item.command}>{item.title}</strong>
            <pre>{item.command}</pre>
            <div>
              <button
                onClick={() =>
                  void navigator.clipboard
                    .writeText(item.command)
                    .then(() => setNotice('已复制'))
                    .catch((e) => setNotice(String(e)))
                }
              >
                <Copy size={12} />
                复制
              </button>
              <button
                disabled={
                  !terminalId ||
                  !['connected', 'running'].includes(status ?? '')
                }
                onClick={() => insert(item.command)}
              >
                插入
              </button>
            </div>
          </article>
        ))}
        {!items.length && (
          <div className="empty-caption">
            {tab === 'snippets' ? '在 Snippets 中保存常用命令' : '尚未读取历史'}
          </div>
        )}
      </div>
      {hostId && errors[hostId] && (
        <p className="sftp-error">{errors[hostId]}</p>
      )}
      {notice && (
        <p role="status" className="form-note">
          {notice}
        </p>
      )}
    </aside>
  );
}
