import { usePreferences } from '../lib/ui-store';
import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  Cloud,
  Command,
  CornerDownLeft,
  FolderOpen,
  Plus,
  Radio,
  Search,
  Server,
  Sparkles,
  SquareTerminal,
  Terminal,
  X,
  Sun,
  Hexagon,
  type LucideIcon,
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
import {
  parseEndpoint,
  endpointLabel,
  matchesHost,
  type Endpoint,
} from '../lib/quick-connect';
import { Horizon } from './Horizon';

const profiles = [
  { name: 'PowerShell', icon: Terminal, agent: undefined },
  { name: 'Codex', icon: Hexagon, agent: 'codex' },
  { name: 'Claude Code', icon: Sun, agent: 'claude' },
  { name: 'Gemini CLI', icon: Sparkles, agent: 'gemini' },
] as const;
type Result = {
  label: string;
  hint: string;
  icon: LucideIcon;
  run: () => void;
  disabled?: boolean;
};
export type HostAction =
  | { type: 'add'; endpoint?: Endpoint }
  | { type: 'connect' | 'tmux'; host: Host };

export function TerminalLauncher({
  tabs,
  hosts,
  onLaunch,
  onSelect,
  onHosts,
  onSync,
  onHostAction,
  compact = false,
  hostError,
  focusKey,
}: {
  tabs: WorkTab[];
  hosts: Host[];
  onLaunch: (request: TerminalRequest, title: string, host?: Host) => void;
  onSelect: (id: string) => void;
  onHosts: () => void;
  onSync: () => void;
  onHostAction: (action: HostAction) => void;
  compact?: boolean;
  hostError?: string;
  focusKey: number;
}) {
  const sessions = useTerminalStatus((s) => s.sessions);
  const [environment, setEnvironment] =
    useState<Awaited<ReturnType<typeof backend.environments>>>();
  const [distribution, setDistribution] = useState('');
  const home = usePreferences((s) => s.defaultDirectory);
  const [override, setLocalPath] = useState<string>();
  const localPath = override ?? home;
  useEffect(() => setLocalPath(undefined), [home]);
  const [linuxPath, setLinuxPath] = useState('');
  const [query, setQuery] = useState('');
  const [cursor, point] = useState(0);
  const [error, setError] = useState('');
  const [browsing, setBrowsing] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const [pathOpen, togglePath] = useState(false);
  useEffect(() => {
    if (desktop)
      void backend
        .environments()
        .then(setEnvironment)
        .catch((e) => setError(String(e)));
  }, []);
  useEffect(() => {
    search.current?.focus();
    search.current?.select();
  }, [focusKey]);
  const directory = (distribution ? linuxPath : localPath).trim() || undefined;
  const start = (agent?: AgentCli) => {
    if (!desktop || browsing) return;
    const name = distribution
      ? 'WSL · ' + distribution
      : profiles.find((p) => p.agent === agent)!.name;
    const folder = directory?.split(/[\\/]/).filter(Boolean).at(-1);
    onLaunch(
      distribution
        ? { type: 'wsl', distribution, directory }
        : { type: 'local', directory, agent },
      folder ? name + ' · ' + folder : name,
    );
  };
  const q = query.trim().toLowerCase();
  const active = tabs
    .filter((tab) =>
      [
        tab.title,
        sessions[tab.id]?.cwd,
        tab.directory,
        tab.distribution,
        tab.persistentSession,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q),
    )
    .sort(
      (a, b) =>
        Number(isLive(sessions[b.id])) - Number(isLive(sessions[a.id])) ||
        (sessions[b.id]?.startedAt ?? 0) - (sessions[a.id]?.startedAt ?? 0),
    );
  const remote = hosts.filter((h) => matchesHost(h, query));
  const ssh = (host: Host) => onHostAction({ type: 'connect', host });
  const tmux = (host: Host) => onHostAction({ type: 'tmux', host });
  const endpoint = parseEndpoint(query);
  const add = () => onHostAction({ type: 'add', endpoint });
  const open = compact || !!q;
  const actions: Result[] = [
    ...active.map((tab) => ({
      label: tab.title,
      hint:
        sessions[tab.id]?.cwd ??
        tab.directory ??
        ui('Switch session', '切换会话'),
      icon: SquareTerminal,
      run: () => onSelect(tab.id),
    })),
    ...remote.map((host) => ({
      label: host.name,
      hint: endpointLabel(host),
      icon: Server,
      run: () => ssh(host),
    })),
    ...(!remote.length && endpoint
      ? [
          {
            label: ui('Set up SSH host', '填写 SSH 主机'),
            hint: endpointLabel(endpoint),
            icon: Plus,
            run: add,
          },
        ]
      : []),
    ...profiles
      .filter((p) => !distribution && p.name.toLowerCase().includes(q))
      .map((p) => ({
        label: p.name,
        hint: ui('Local', '本地'),
        icon: p.icon,
        run: () => start(p.agent),
        disabled: !desktop,
      })),
    ...(environment?.wslDistributions ?? [])
      .filter((d) => ('wsl ' + d).toLowerCase().includes(q))
      .map((d) => ({
        label: 'WSL · ' + d,
        hint: ui('Local', '本地'),
        icon: Terminal,
        run: () =>
          onLaunch(
            { type: 'wsl', distribution: d, directory: linuxPath || undefined },
            'WSL · ' + d,
          ),
      })),
    ...[
      { label: ui('New host', '新建主机'), hint: 'SSH', icon: Plus, run: add },
      {
        label: ui('Sync with Nutstore', '坚果云同步'),
        hint: 'WebDAV',
        icon: Cloud,
        run: onSync,
      },
      {
        label: ui('Manage hosts', '管理主机'),
        hint: 'SSH',
        icon: Server,
        run: onHosts,
      },
    ].filter((p) => (p.label + ' ' + p.hint).toLowerCase().includes(q)),
    ...hosts
      .filter((h) =>
        ('tmux ' + h.name + ' ' + h.target).toLowerCase().includes(q),
      )
      .map((host) => ({
        label: 'tmux · ' + host.name,
        hint: ui('Create or attach', '新建或接回'),
        icon: Radio,
        run: () => tmux(host),
      })),
  ];
  const current = Math.min(cursor, actions.length - 1);
  useEffect(() => {
    results.current?.children[current]?.scrollIntoView({ block: 'nearest' });
  }, [current, open]);
  const clear = () => {
    setQuery('');
    point(0);
    search.current?.focus();
  };
  const placeholder = distribution
    ? '/home/…'
    : (environment?.localHome ?? ui('Home directory', '用户主目录'));
  const connected = tabs.filter((tab) => isLive(sessions[tab.id])).length;
  return (
    <div className={'launchpad' + (compact ? ' compact' : '')}>
      <div className="pad-inner">
        {!compact && (
          <div className="pad-cover">
            <Horizon />
            <div className="pad-title">
              <div className="pad-kicker">
                <i /> ROVIDE <span>/</span> WORKSPACE
              </div>
              <h1>{ui('Workspace', '工作台')}</h1>
              <p>
                {hosts.length} {ui('hosts', '台主机')}
                <b>·</b>
                {connected} {ui('active sessions', '个活跃会话')}
              </p>
            </div>
          </div>
        )}
        <div className="pad-search">
          <Search size={19} />
          <input
            ref={search}
            type="text"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={query}
            role="combobox"
            aria-expanded={open}
            aria-controls={open ? 'pad-results' : undefined}
            aria-activedescendant={
              open && current >= 0 ? 'pad-' + current : undefined
            }
            placeholder={ui(
              'Search sessions, hosts, commands or enter user@host:port',
              '搜索会话、主机、命令，或输入 user@host:port',
            )}
            aria-label={ui('Quick connect', '快速连接')}
            onChange={(e) => {
              setQuery(e.target.value);
              point(0);
              results.current?.scrollTo(0, 0);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Escape' && query) {
                e.preventDefault();
                e.stopPropagation();
                clear();
              } else if (
                open &&
                actions.length &&
                ['ArrowUp', 'ArrowDown'].includes(e.key)
              ) {
                e.preventDefault();
                point(
                  (current + (e.key === 'ArrowUp' ? -1 : 1) + actions.length) %
                    actions.length,
                );
              } else if (e.key === 'Enter') {
                e.preventDefault();
                if (open) actions[current]?.run();
                else start();
              }
            }}
          />
          {query ? (
            <button aria-label={t('清除')} onClick={clear}>
              <X size={16} />
            </button>
          ) : compact ? (
            <kbd>Esc</kbd>
          ) : (
            <kbd>Ctrl K</kbd>
          )}
        </div>
        {open ? (
          <>
            <div
              className="pad-results"
              ref={results}
              id="pad-results"
              role="listbox"
            >
              {actions.map((item, i) => (
                <button
                  role="option"
                  id={'pad-' + i}
                  aria-selected={i === current}
                  key={i}
                  disabled={item.disabled}
                  onMouseMove={() => point(i)}
                  onClick={item.run}
                >
                  <item.icon size={17} />
                  <strong>{item.label}</strong>
                  <small>{item.hint}</small>
                  {i === current && <CornerDownLeft size={16} />}
                </button>
              ))}
              {!actions.length && (
                <p>
                  {ui(
                    'No results. Try user@host:port.',
                    '没有匹配项，试试 user@host:port。',
                  )}
                </p>
              )}
            </div>
            <div className="pad-help">
              <kbd>↑ ↓</kbd>
              {ui('Select', '选择')}
              <kbd>Enter</kbd>
              {ui('Open', '打开')}
              <kbd>Esc</kbd>
              {ui('Back', '返回')}
            </div>
          </>
        ) : (
          <>
            {active.length > 0 && (
              <section className="pad-live">
                <h2>
                  {ui('Sessions', '继续会话')}
                  <span>{active.length}</span>
                </h2>
                <div className="session-ribbon">
                  {active.map((tab) => {
                    const status = sessions[tab.id];
                    return (
                      <button key={tab.id} onClick={() => onSelect(tab.id)}>
                        <i
                          data-live={isLive(status)}
                          data-unread={!!status?.unread}
                        />
                        <strong>{tab.title}</strong>
                        <small>
                          {status?.unread
                            ? ui('New output', '有新输出')
                            : status?.status === 'connecting'
                              ? t('连接中')
                              : isLive(status)
                                ? tab.persistentSession
                                  ? 'tmux'
                                  : t('运行中')
                                : t('已断开')}
                        </small>
                        <ArrowRight size={15} />
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
            <section>
              <h2>
                {ui('Quick launch', '快速启动')}
                <button
                  className="pad-dir"
                  aria-expanded={pathOpen}
                  onClick={() => togglePath((v) => !v)}
                  title={directory || placeholder}
                >
                  <FolderOpen size={15} />
                  <span>
                    {directory ||
                      (distribution
                        ? placeholder
                        : ui('Home directory', '用户主目录'))}
                  </span>
                  <ChevronDown size={14} />
                </button>
              </h2>
              {pathOpen && (
                <form
                  className="pad-path"
                  onSubmit={(e) => {
                    e.preventDefault();
                    start();
                  }}
                >
                  <select
                    aria-label={ui('Shell', '终端环境')}
                    value={distribution}
                    onChange={(e) => setDistribution(e.target.value)}
                  >
                    <option value="">PowerShell</option>
                    {environment?.wslDistributions.map((d) => (
                      <option key={d} value={d}>
                        WSL · {d}
                      </option>
                    ))}
                  </select>
                  <input
                    autoFocus
                    aria-label={ui('Working directory', '工作目录')}
                    placeholder={placeholder}
                    value={distribution ? linuxPath : localPath}
                    onChange={(e) =>
                      (distribution ? setLinuxPath : setLocalPath)(
                        e.target.value,
                      )
                    }
                  />
                  {!distribution && (
                    <button
                      type="button"
                      disabled={!desktop || browsing}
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
                  <button type="submit" disabled={!desktop || browsing}>
                    {ui('Open', '打开')}
                    <ArrowRight size={15} />
                  </button>
                </form>
              )}
              <div className="profile-grid">
                {profiles
                  .filter((p) => !distribution || !p.agent)
                  .map((p) => (
                    <button
                      key={p.name}
                      data-profile={p.agent ?? 'local'}
                      disabled={!desktop || browsing}
                      onClick={() => start(p.agent)}
                    >
                      <span>
                        <p.icon size={21} />
                      </span>
                      <strong>
                        {distribution ? 'WSL · ' + distribution : p.name}
                      </strong>
                      <ArrowRight size={15} />
                    </button>
                  ))}
                {environment?.wslDistributions.map((d) => (
                  <button
                    key={d}
                    data-profile="wsl"
                    onClick={() =>
                      onLaunch(
                        {
                          type: 'wsl',
                          distribution: d,
                          directory: linuxPath || undefined,
                        },
                        'WSL · ' + d,
                      )
                    }
                  >
                    <span>
                      <Command size={18} />
                    </span>
                    <strong>WSL · {d}</strong>
                    <ArrowRight size={15} />
                  </button>
                ))}
              </div>
              {error && <p role="alert">{error}</p>}
            </section>
            <section>
              <h2>
                {ui('SSH hosts', '远程主机')}
                <span>{hosts.length}</span>
                {hosts.length > 0 && (
                  <button className="pad-dir" onClick={onHosts}>
                    {ui('All hosts', '全部主机')}
                    <ArrowRight size={15} />
                  </button>
                )}
              </h2>
              {hostError && <p role="alert">{hostError}</p>}
              {hosts.slice(0, 6).map((h) => (
                <div className="pad-host" key={h.id}>
                  <button onClick={() => ssh(h)}>
                    <Server size={17} />
                    <strong>{h.name}</strong>
                    <small>{endpointLabel(h)}</small>
                  </button>
                  <button
                    onClick={() => tmux(h)}
                    title={ui('Persistent session', '持久会话')}
                  >
                    <Radio size={15} />
                    tmux
                  </button>
                  <button
                    aria-label={ui('Connect', '连接') + ' ' + h.name}
                    onClick={() => ssh(h)}
                  >
                    <ArrowRight size={17} />
                  </button>
                </div>
              ))}
              <div className="pad-connect">
                <button onClick={add}>
                  <Plus size={18} />
                  {ui('New SSH host', '新建 SSH 主机')}
                </button>
                <button onClick={onSync}>
                  <Cloud size={17} />
                  {ui('Sync from Nutstore', '从坚果云同步')}
                </button>
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
