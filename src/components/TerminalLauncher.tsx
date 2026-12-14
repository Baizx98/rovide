import { useEffect, useState } from 'react';
import {
  ArrowRight,
  FolderOpen,
  Search,
  Server,
  SquareTerminal,
  Terminal,
} from 'lucide-react';
import {
  backend,
  desktop,
  type AgentCli,
  type Host,
  type TerminalRequest,
} from '../lib/backend';
import { t, ui } from '../lib/i18n';
import type { WorkTab } from '../lib/store';
import { useTerminalStatus, isLive } from '../lib/terminal-runtime';
import { Button } from './ui/button';

const agents: Record<AgentCli, string> = {
  codex: 'Codex',
  claude: 'Claude Code',
  gemini: 'Gemini CLI',
};

export function TerminalLauncher({
  tabs,
  hosts,
  initialDirectory,
  onLaunch,
  onSelect,
  onHosts,
}: {
  tabs: WorkTab[];
  hosts: Host[];
  initialDirectory?: string;
  onLaunch: (request: TerminalRequest, title: string, host?: Host) => void;
  onSelect: (id: string) => void;
  onHosts: () => void;
}) {
  const sessions = useTerminalStatus((s) => s.sessions);
  const [environment, setEnvironment] =
    useState<Awaited<ReturnType<typeof backend.environments>>>();
  const [distribution, setDistribution] = useState('');
  const [localPath, setLocalPath] = useState(initialDirectory ?? '');
  const [linuxPath, setLinuxPath] = useState('');
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [browsing, setBrowsing] = useState(false);
  useEffect(() => {
    if (desktop)
      void backend
        .environments()
        .then(setEnvironment)
        .catch((e) => setError(String(e)));
  }, []);
  const directory = (distribution ? linuxPath : localPath).trim() || undefined;
  const start = (agent?: AgentCli) => {
    if (!desktop || browsing) return;
    const name = distribution
      ? 'WSL · ' + distribution
      : agent
        ? agents[agent]
        : 'PowerShell';
    const folder = directory?.split(/[\\/]/).filter(Boolean).at(-1);
    onLaunch(
      distribution
        ? { type: 'wsl', distribution, directory }
        : { type: 'local', directory, agent },
      folder ? name + ' · ' + folder : name,
    );
  };
  const matches = (text: string) =>
    text.toLowerCase().includes(query.trim().toLowerCase());
  const recent = tabs
    .filter((tab) =>
      matches(
        [
          tab.title,
          sessions[tab.id]?.cwd ?? tab.directory,
          tab.distribution,
        ].join(' '),
      ),
    )
    .sort(
      (a, b) =>
        Number(isLive(sessions[b.id])) - Number(isLive(sessions[a.id])) ||
        (sessions[b.id]?.startedAt ?? 0) - (sessions[a.id]?.startedAt ?? 0),
    );
  const remote = hosts.filter((host) =>
    matches([host.name, host.target, ...(host.tags ?? [])].join(' ')),
  );
  const placeholder = distribution
    ? '/home/…'
    : (environment?.localHome ?? ui('Home directory', '用户主目录'));
  return (
    <div className="terminal-launcher">
      <div className="launcher-content">
        <h1>
          <SquareTerminal size={24} />
          {t('新建终端')}
        </h1>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            start();
          }}
        >
          <select
            aria-label={ui('Shell', '终端环境')}
            value={distribution}
            onChange={(event) => setDistribution(event.target.value)}
          >
            <option value="">PowerShell</option>
            {environment?.wslDistributions.map((name) => (
              <option key={name} value={name}>
                WSL · {name}
              </option>
            ))}
          </select>
          <div className="launcher-path">
            <input
              autoFocus
              aria-label={ui('Working directory', '工作目录')}
              placeholder={placeholder}
              value={distribution ? linuxPath : localPath}
              onChange={(event) =>
                (distribution ? setLinuxPath : setLocalPath)(event.target.value)
              }
            />
            {!distribution && (
              <button
                type="button"
                disabled={!desktop || browsing}
                title={ui('Choose folder', '选择文件夹')}
                aria-label={ui('Choose folder', '选择文件夹')}
                onClick={async () => {
                  setBrowsing(true);
                  setError('');
                  try {
                    const path = await backend.pickTerminalFolder();
                    if (path) setLocalPath(path);
                  } catch (e) {
                    setError(String(e));
                  } finally {
                    setBrowsing(false);
                  }
                }}
              >
                <FolderOpen size={17} />
              </button>
            )}
          </div>
          <Button type="submit" disabled={!desktop || browsing}>
            {ui('Open', '打开')}
            <ArrowRight size={15} />
          </Button>
        </form>
        {!distribution && (
          <div className="launcher-agents">
            <span>{ui('Run in this folder', '在此目录启动')}</span>
            {(Object.keys(agents) as AgentCli[]).map((agent) => (
              <button
                key={agent}
                disabled={!desktop || browsing}
                onClick={() => start(agent)}
              >
                <Terminal size={14} />
                {agents[agent]}
              </button>
            ))}
          </div>
        )}
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
        {!desktop && (
          <p className="muted">
            {ui(
              'Open Rovide desktop to start a terminal.',
              '请在 Rovide 桌面版中启动终端。',
            )}
          </p>
        )}
        <div className="launcher-search">
          <Search size={16} />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label={ui(
              'Search sessions and SSH hosts',
              '搜索会话和 SSH 主机',
            )}
            placeholder={ui(
              'Search sessions and SSH hosts',
              '搜索会话和 SSH 主机',
            )}
          />
        </div>
        {!!recent.length && (
          <section>
            <h2>{ui('Sessions', '终端会话')}</h2>
            {recent.map((tab) => {
              const status = sessions[tab.id];
              const detail =
                status?.cwd ??
                tab.directory ??
                hosts.find((h) => h.id === tab.hostId)?.target ??
                tab.distribution ??
                environment?.localHome;
              return (
                <button
                  key={tab.id}
                  className="launcher-row"
                  onClick={() => onSelect(tab.id)}
                >
                  <SquareTerminal size={16} />
                  <strong>{tab.title}</strong>
                  <span title={detail}>{detail}</span>
                  <small data-live={isLive(status)}>
                    {status?.status === 'connecting'
                      ? t('连接中')
                      : status?.unread
                        ? ui('New output', '有新输出')
                        : isLive(status)
                          ? t('运行中')
                          : status?.status === 'error'
                            ? t('异常')
                            : t('已断开')}
                  </small>
                </button>
              );
            })}
          </section>
        )}
        <section>
          <h2>
            SSH{' '}
            <button onClick={onHosts}>
              {ui('Manage hosts', '管理主机')}
              <ArrowRight size={14} />
            </button>
          </h2>
          {remote.map((host) => (
            <button
              className="launcher-row"
              key={host.id}
              disabled={!desktop}
              onClick={() =>
                onLaunch({ type: 'ssh', hostId: host.id }, host.name, host)
              }
            >
              <Server size={16} />
              <strong>{host.name}</strong>
              <span>{host.target}</span>
              <ArrowRight size={15} />
            </button>
          ))}
          {!remote.length && (
            <p className="muted">
              {query
                ? ui('No matching hosts', '没有匹配的主机')
                : ui('No saved hosts', '暂无已保存的主机')}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
