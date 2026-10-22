import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  Activity,
  ArrowDownToLine,
  ArrowRight,
  ArrowUpRight,
  Bot,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Command,
  Cpu,
  Files,
  Folder,
  FolderOpen,
  GitBranch,
  Keyboard,
  LayoutPanelLeft,
  LoaderCircle,
  Monitor,
  PanelBottom,
  PanelRight,
  Plus,
  Search,
  Server,
  Settings2,
  ShieldCheck,
  Sparkles,
  SquareTerminal,
  Trash2,
  Unplug,
  Workflow,
  X,
  type LucideIcon,
} from 'lucide-react';
import { Button } from './components/ui/button';
import { useAppStore } from './lib/store';
import { getAppInfo, type AppInfo } from './lib/backend';
import {
  validateWorkspace,
  type View,
  type WorkspaceInput,
} from './lib/workspace';

const navigation: { id: View; label: string; icon: LucideIcon }[] = [
  { id: 'welcome', label: '工作台', icon: LayoutPanelLeft },
  { id: 'files', label: '文件', icon: Files },
  { id: 'hosts', label: 'SSH 主机', icon: Server },
  { id: 'dashboard', label: '服务器监控', icon: Activity },
];
const titles: Record<View, string> = {
  welcome: '开始使用',
  files: '远程文件',
  hosts: 'SSH 主机',
  dashboard: '服务器监控',
  settings: '设置',
};
function readView(): View {
  const v = location.hash.slice(1);
  return [...navigation.map((n) => n.id), 'settings'].includes(v)
    ? (v as View)
    : 'welcome';
}

export default function App() {
  const store = useAppStore();
  const active = store.workspaces.find((w) => w.id === store.activeId);
  const [view, setView] = useState<View>(readView);
  const [dialog, setDialog] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [terminalTab, setTerminalTab] = useState('终端');
  const [info, setInfo] = useState<AppInfo>();
  const [backendError, setBackendError] = useState(false);
  useEffect(() => {
    getAppInfo()
      .then(setInfo)
      .catch(() => setBackendError(true));
  }, []);
  useEffect(() => {
    const onHash = () => setView(readView());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const navigate = (next: View) => {
    location.hash = next;
    setView(next);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setDialog(true);
      }
      if ((e.ctrlKey || e.metaKey) && e.key === '`') {
        e.preventDefault();
        useAppStore.getState().toggleTerminal();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#welcome" aria-label="Rovide 首页">
          <Logo />
          <span>
            rovide<span className="brand-dot">.</span>
          </span>
        </a>
        <span className="topbar-divider" />
        <span className="topbar-context">
          <Folder size={14} />
          {active?.name ?? '你的远程工作空间'}
          <ChevronDown size={12} />
        </span>
        <button className="workspace-launcher" onClick={() => setDialog(true)}>
          <Search size={14} />
          <span>打开一个工作区，开始构建</span>
          <kbd>Ctrl K</kbd>
        </button>
        <div className="topbar-actions">
          <span className="phase-label">
            PHASE 0 <span>PREVIEW</span>
          </span>
          <IconButton
            label="切换终端面板"
            icon={PanelBottom}
            active={store.terminalVisible}
            onClick={store.toggleTerminal}
          />
          <IconButton
            label="切换 Agent 面板"
            icon={PanelRight}
            active={store.agentVisible}
            onClick={store.toggleAgent}
          />
        </div>
      </header>

      <div className="workbench">
        <nav className="activity-rail" aria-label="主导航">
          <div className="rail-top">
            {navigation.map((n) => (
              <IconButton
                key={n.id}
                label={n.label}
                icon={n.icon}
                active={view === n.id}
                onClick={() => navigate(n.id)}
              />
            ))}
          </div>
          <div className="rail-bottom">
            <IconButton
              label="使用帮助"
              icon={CircleHelp}
              onClick={() => navigate('welcome')}
            />
            <IconButton
              label="设置"
              icon={Settings2}
              active={view === 'settings'}
              onClick={() => navigate('settings')}
            />
            <div className="avatar" title="本地配置">
              R
            </div>
          </div>
        </nav>

        <aside className="sidebar">
          <div className="sidebar-heading">
            <span>工作空间</span>
            <IconButton
              label="新建工作区"
              icon={Plus}
              onClick={() => setDialog(true)}
            />
          </div>
          <div className="sidebar-scroll">
            <div className="section-label">
              <span>我的工作区</span>
              <span>{store.workspaces.length.toString().padStart(2, '0')}</span>
            </div>
            {store.workspaces.length === 0 ? (
              <button
                className="empty-workspace"
                onClick={() => setDialog(true)}
              >
                <span className="dashed-icon">
                  <Plus size={17} />
                </span>
                <span>
                  添加第一个工作区<small>连接主机之前，先安放项目。</small>
                </span>
              </button>
            ) : (
              <div className="workspace-list">
                {store.workspaces.map((w) => (
                  <button
                    key={w.id}
                    onClick={() => store.selectWorkspace(w.id)}
                    className={`workspace-item ${w.id === active?.id ? 'selected' : ''}`}
                  >
                    <FolderOpen size={16} />
                    <span>
                      {w.name}
                      <small>{w.host}</small>
                    </span>
                    {w.id === active?.id && <span className="selected-dot" />}
                  </button>
                ))}
              </div>
            )}
            <div className="section-label section-gap">工作区工具</div>
            {navigation.map((n) => (
              <button
                key={n.id}
                className={`sidebar-nav ${view === n.id ? 'selected' : ''}`}
                onClick={() => navigate(n.id)}
              >
                <n.icon size={16} />
                <span>{n.label}</span>
                {n.id === 'welcome' ? (
                  <span className="tiny-tag">首页</span>
                ) : (
                  <ChevronRight size={13} />
                )}
              </button>
            ))}
            <div className="section-label section-gap">连接信息</div>
            <div className="connection-info">
              <span className="offline-dot" />
              未连接服务器
            </div>
            <p className="sidebar-note">
              {active
                ? `${active.username}@${active.host}:${active.port}`
                : '通过 SSH 与你的 Linux 服务器建立连接。'}
            </p>
            {active && (
              <div className="sidebar-path" title={active.directory}>
                {active.directory}
              </div>
            )}
          </div>
          <div className="sidebar-footer">
            <span className="small-logo">
              <Workflow size={15} />
            </span>
            <div>
              Remote-first.
              <br />
              <span>为专注的开发而构建。</span>
            </div>
            <ArrowUpRight size={14} />
          </div>
        </aside>

        <main className="main-column">
          <div className="editor-tabbar">
            <div className="editor-tab">
              <span className="teal">
                <LayoutPanelLeft size={14} />
              </span>
              {titles[view]}
              <span className="tab-dot" />
            </div>
            <div className="editor-tab-fill" />
            <span className="tab-context">
              {active ? active.name : 'Rovide'}
            </span>
          </div>
          <div
            className="center-content"
            key={`${view}-${active?.id ?? 'empty'}`}
          >
            {view === 'welcome' && (
              <>
                <div className="welcome-heading">
                  <div className="eyebrow">
                    <span /> YOUR REMOTE WORKSPACE
                  </div>
                  <h1>
                    开发，从这里开始<span>。</span>
                  </h1>
                  <p>你的服务器、代码和 Agent。终于，在同一个工作空间。</p>
                </div>
                <div className="welcome-grid">
                  <button
                    className="start-card primary-card"
                    onClick={() => setDialog(true)}
                  >
                    <div className="card-icon">
                      <Plus size={22} />
                    </div>
                    <h2>创建工作区</h2>
                    <p>
                      指定 SSH 主机与远程目录，
                      <br />
                      为下一个项目准备好空间。
                    </p>
                    <span className="card-link">
                      开始配置 <ArrowRight size={15} />
                    </span>
                    <div className="card-art">
                      <div />
                      <div />
                      <div />
                    </div>
                  </button>
                  <button
                    className="start-card"
                    onClick={() => navigate('hosts')}
                  >
                    <div className="card-icon neutral">
                      <Server size={21} />
                    </div>
                    <h2>管理 SSH 主机</h2>
                    <p>
                      从服务器出发，
                      <br />
                      让远程开发回归简单。
                    </p>
                    <span className="card-link muted">
                      查看主机 <ArrowRight size={15} />
                    </span>
                    <span className="card-phase">PHASE 1</span>
                  </button>
                </div>
                <section className="recent-section">
                  <div className="content-section-heading">
                    <h2>
                      最近的工作区 <span>{store.workspaces.length}</span>
                    </h2>
                    <button
                      className="text-button"
                      onClick={() => setDialog(true)}
                    >
                      <Plus size={13} />
                      添加工作区
                    </button>
                  </div>
                  {store.workspaces.length ? (
                    <div className="recent-list">
                      {store.workspaces.map((w) => (
                        <button
                          key={w.id}
                          className={`recent-workspace ${active?.id === w.id ? 'current' : ''}`}
                          onClick={() => store.selectWorkspace(w.id)}
                        >
                          <span className="recent-folder">
                            <FolderOpen size={19} />
                          </span>
                          <span>
                            <strong>{w.name}</strong>
                            <small>
                              {w.username}@{w.host} · {w.directory}
                            </small>
                          </span>
                          <span className="recent-state">
                            {active?.id === w.id ? '当前工作区' : '切换工作区'}
                          </span>
                          <ArrowRight size={14} />
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="recent-empty">
                      <div className="recent-folder">
                        <FolderOpen size={23} />
                      </div>
                      <h3>还没有工作区</h3>
                      <p>添加你的第一个项目，这里将保留它的位置。</p>
                      <button
                        className="text-button"
                        onClick={() => setDialog(true)}
                      >
                        创建一个工作区 <ArrowUpRight size={13} />
                      </button>
                    </div>
                  )}
                </section>
                <div className="journey">
                  <span className="journey-icon">
                    <Sparkles size={17} />
                  </span>
                  <div>
                    <strong>轻装上阵，专注构建。</strong>
                    <p>从一个 SSH 连接，到完整的 Agent 开发体验。</p>
                  </div>
                  <span className="journey-tag">一步一步，连接一切</span>
                </div>
                <div className="welcome-footnote">
                  <ShieldCheck size={13} /> 配置仅保存在本机 <span>·</span>{' '}
                  使用现有 Tailscale 网络 <span>·</span> Agent 原生协议
                </div>
              </>
            )}

            {view === 'hosts' && (
              <>
                <PageHeading
                  eyebrow="CONNECTIONS"
                  title="SSH 主机"
                  description="每一个远程项目，都从一个可靠的连接开始。"
                />
                <div className="page-toolbar">
                  <label className="search-input">
                    <Search size={14} />
                    <input
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                      placeholder="筛选主机或工作区…"
                    />
                  </label>
                  <Button size="sm" onClick={() => setDialog(true)}>
                    <Plus size={14} />
                    添加工作区
                  </Button>
                </div>
                {store.workspaces.length ? (
                  <div className="host-list">
                    {store.workspaces
                      .filter((w) =>
                        `${w.name} ${w.host}`
                          .toLowerCase()
                          .includes(filter.toLowerCase()),
                      )
                      .map((w) => (
                        <div className="host-row" key={w.id}>
                          <Server size={22} />
                          <div>
                            <h3>{w.name}</h3>
                            <p>
                              {w.username}@{w.host}:{w.port}
                            </p>
                            <small>{w.directory}</small>
                          </div>
                          <span className="badge">未连接</span>
                          <IconButton
                            label={`移除工作区 ${w.name}`}
                            icon={Trash2}
                            onClick={() => setRemovingId(w.id)}
                          />
                        </div>
                      ))}
                    {!store.workspaces.some((w) =>
                      `${w.name} ${w.host}`
                        .toLowerCase()
                        .includes(filter.toLowerCase()),
                    ) && <p className="inline-note">没有匹配的工作区。</p>}
                  </div>
                ) : (
                  <EmptyState
                    icon={Server}
                    title="你的服务器，尚待连接"
                    description="先保存主机地址与项目目录。真实 SSH 认证和连接将在 Phase 1 实现。"
                    action={
                      <Button onClick={() => setDialog(true)}>
                        <Plus size={15} />
                        配置第一个工作区
                      </Button>
                    }
                  />
                )}
                <Notice>
                  Phase 0 仅保存工作区配置。密钥认证、SSH
                  Config、主机分组和连接管理在 Phase 1 接入。
                </Notice>
              </>
            )}

            {view === 'files' && (
              <>
                <PageHeading
                  eyebrow="EXPLORER"
                  title="远程文件"
                  description={
                    active
                      ? `${active.name} / ${active.directory}`
                      : '让远程代码触手可及。'
                  }
                />
                <EmptyState
                  icon={FolderOpen}
                  title={active ? '文件树等待 SFTP 接入' : '先选择一个工作区'}
                  description={
                    active
                      ? `已选择 ${active.username}@${active.host}，当前未建立远程连接。SFTP 文件树将在 Phase 2 接入。`
                      : '创建工作区，指定 SSH 主机与远程项目目录。'
                  }
                  action={
                    !active && (
                      <Button onClick={() => setDialog(true)}>
                        <Plus size={15} />
                        创建工作区
                      </Button>
                    )
                  }
                />
                <Notice>
                  文件内容、编辑器标签和 Diff 在 Phase 2–3
                  实现。当前没有读取或修改远程文件。
                </Notice>
              </>
            )}

            {view === 'dashboard' && (
              <>
                <PageHeading
                  eyebrow="SERVER OVERVIEW"
                  title="服务器监控"
                  description="从一个面板，了解服务器的每一次脉动。"
                />
                <div className="metric-grid">
                  {[
                    { icon: Cpu, title: 'CPU / 内存' },
                    { icon: Monitor, title: 'GPU / 显存' },
                    { icon: ArrowDownToLine, title: '磁盘 / 网络' },
                  ].map((m) => (
                    <div className="metric-card" key={m.title}>
                      <m.icon size={18} />
                      <h3>{m.title}</h3>
                      <strong>—</strong>
                      <small>等待真实采集数据</small>
                    </div>
                  ))}
                </div>
                <EmptyState
                  icon={Activity}
                  title="监控采集尚未接入"
                  description="Phase 5 将通过 SSH 采集真实系统指标，无需安装远程常驻服务。"
                />
                <Notice>此页仅预留监控入口，没有生成模拟指标。</Notice>
              </>
            )}

            {view === 'settings' && (
              <>
                <PageHeading
                  eyebrow="PREFERENCES"
                  title="让空间适合你"
                  description="简单的配置，专注的工作环境。"
                />
                <div className="settings-group">
                  <h2>面板布局</h2>
                  <SettingRow
                    icon={Bot}
                    title="Agent 面板"
                    description="在右侧保留原生 Agent 会话区域。"
                  >
                    <Toggle
                      label="显示 Agent 面板"
                      value={store.agentVisible}
                      onChange={store.toggleAgent}
                    />
                  </SettingRow>
                  <SettingRow
                    icon={SquareTerminal}
                    title="终端面板"
                    description="在底部保留远程终端区域。"
                  >
                    <Toggle
                      label="显示终端面板"
                      value={store.terminalVisible}
                      onChange={store.toggleTerminal}
                    />
                  </SettingRow>
                </div>
                <div className="settings-group">
                  <h2>关于 Rovide</h2>
                  <SettingRow
                    icon={Workflow}
                    title="Rovide 0.1.0"
                    description="Remote-first · Agent-native · Tauri 2"
                  >
                    <span className="badge">Phase 0</span>
                  </SettingRow>
                  <SettingRow
                    icon={ShieldCheck}
                    title="本地配置"
                    description="工作区与布局保存在当前应用的本地存储中；不保存密码或私钥。"
                  >
                    <Check size={17} className="teal" />
                  </SettingRow>
                  <SettingRow
                    icon={Monitor}
                    title="运行环境"
                    description={
                      backendError
                        ? '桌面 IPC 调用失败，请检查 Rust 后端。'
                        : info?.platform === 'browser-preview'
                          ? '浏览器界面预览 · 桌面 IPC 需在 Tauri 中验证'
                          : info
                            ? `Tauri IPC 已连接 · ${info.platform}`
                            : '正在读取运行环境…'
                    }
                  >
                    <span className="badge">
                      {info?.platform === 'browser-preview'
                        ? 'Web'
                        : backendError
                          ? '错误'
                          : info
                            ? 'Desktop'
                            : '…'}
                    </span>
                  </SettingRow>
                </div>
                <div className="shortcut-card">
                  <Keyboard size={20} />
                  <div>
                    <strong>保持双手在键盘上</strong>
                    <p>
                      <kbd>Ctrl K</kbd> 创建工作区 <span>·</span>{' '}
                      <kbd>Ctrl `</kbd> 切换终端
                    </p>
                  </div>
                </div>
              </>
            )}
          </div>

          {store.terminalVisible && (
            <section className="terminal-panel" aria-label="终端面板">
              <div className="terminal-header">
                <div className="terminal-tabs">
                  {['终端', '输出'].map((t) => (
                    <button
                      key={t}
                      className={terminalTab === t ? 'active' : ''}
                      onClick={() => setTerminalTab(t)}
                    >
                      {t === '终端' ? (
                        <SquareTerminal size={13} />
                      ) : (
                        <CheckCheck size={13} />
                      )}
                      {t}
                    </button>
                  ))}
                </div>
                <span className="terminal-host">
                  {active?.host ?? '没有活动连接'}
                </span>
                <IconButton
                  label="关闭终端面板"
                  icon={X}
                  onClick={store.toggleTerminal}
                />
              </div>
              <div className="terminal-body">
                {terminalTab === '终端' ? (
                  <>
                    <div className="terminal-line">
                      <span className="terminal-prompt">rovide</span>
                      <span className="terminal-path">
                        {' '}
                        / {active?.name ?? 'welcome'}
                      </span>
                      <span className="cursor-block" />
                    </div>
                    <p>等待 SSH 连接。交互式 PTY 终端将在 Phase 1 接入。</p>
                    <span className="terminal-hint">
                      <Unplug size={12} /> 当前没有正在运行的远程会话
                    </span>
                  </>
                ) : (
                  <>
                    <div className="terminal-line">
                      <span className="terminal-prompt">[Phase 0]</span>{' '}
                      工作区界面已就绪
                    </div>
                    <p>
                      配置工作区：{store.workspaces.length} 个 · 当前：
                      {active?.name ?? '未选择'}
                    </p>
                    <span className="terminal-hint">
                      {info?.platform === 'browser-preview'
                        ? '浏览器预览模式'
                        : backendError
                          ? '后端信息读取失败'
                          : info
                            ? `后端已连接：${info.platform}`
                            : '读取后端信息…'}
                    </span>
                  </>
                )}
              </div>
            </section>
          )}
        </main>

        {store.agentVisible && (
          <aside className="agent-panel">
            <div className="agent-heading">
              <span>
                <Sparkles size={15} />
                Agent
              </span>
              <span className="agent-heading-right">
                <span className="tiny-tag">PREVIEW</span>
                <IconButton
                  label="关闭 Agent 面板"
                  icon={X}
                  onClick={store.toggleAgent}
                />
              </span>
            </div>
            <div className="agent-provider">
              <div className="provider-mark">
                <Command size={17} />
              </div>
              <div>
                <strong>Codex</strong>
                <span>你的开发搭档</span>
              </div>
              <span className="badge">待接入</span>
            </div>
            <div className="agent-empty">
              <div className="agent-orbit">
                <div className="orbit-ring" />
                <Sparkles size={26} />
                <span className="orbit-dot" />
              </div>
              <h2>一起，把想法变成代码。</h2>
              <p>
                原生 Agent 体验，
                <br />
                与你的远程工作区紧密相连。
              </p>
              <div className="agent-capabilities">
                <span>
                  <Check size={13} />
                  结构化流式消息
                </span>
                <span>
                  <Check size={13} />
                  命令与文件修改审批
                </span>
                <span>
                  <Check size={13} />
                  上下文与会话恢复
                </span>
              </div>
              <div className="agent-roadmap">
                计划于 Phase 4 接入 <ArrowUpRight size={12} />
              </div>
            </div>
            <div className="agent-composer">
              <div className="agent-context">
                <Folder size={12} />
                <span>{active?.name ?? '尚未选择工作区'}</span>
                <span>上下文</span>
              </div>
              <label className="sr-only" htmlFor="agent-prompt">
                Agent 消息
              </label>
              <textarea
                id="agent-prompt"
                disabled
                placeholder="Agent 接入后，在这里开始对话…"
              />
              <div className="composer-footer">
                <span>
                  <ShieldCheck size={12} />
                  本地优先 · 操作可审阅
                </span>
                <button disabled aria-label="发送消息（Phase 4 接入）">
                  <ArrowRight size={15} />
                </button>
              </div>
            </div>
            <div className="agent-bottom-note">
              尚未启动 Agent，也未发送任何消息。
            </div>
          </aside>
        )}
      </div>
      <footer className="statusbar">
        <span className="status-brand">
          <Workflow size={13} />
          Rovide
        </span>
        <span>
          <span className="offline-dot" />
          未连接
        </span>
        <span className="status-path">
          {active ? `${active.host} : ${active.directory}` : '没有活动工作区'}
        </span>
        <span className="status-right">
          <GitBranch size={12} />
          Phase 0<span className="status-separator">|</span>
          {info?.platform === 'browser-preview' ? '浏览器预览' : 'Tauri 2'}
          <span className="status-separator">|</span>v0.1.0
        </span>
      </footer>
      <WorkspaceDialog open={dialog} onOpenChange={setDialog} />
      <Dialog.Root
        open={removingId !== null}
        onOpenChange={(open) => {
          if (!open) setRemovingId(null);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content className="dialog-content">
            <div className="dialog-icon">
              <FolderOpen size={24} />
            </div>
            <Dialog.Title>移除工作区？</Dialog.Title>
            <Dialog.Description>
              将移除本机保存的“
              {store.workspaces.find((w) => w.id === removingId)?.name}
              ”配置。远程服务器和文件不受影响。
            </Dialog.Description>
            <div className="dialog-actions">
              <Dialog.Close asChild>
                <Button variant="outline">取消</Button>
              </Dialog.Close>
              <Button
                onClick={() => {
                  if (removingId) store.removeWorkspace(removingId);
                  setRemovingId(null);
                }}
              >
                移除本机配置
              </Button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}

function Logo() {
  return (
    <span className="logo-mark">
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M5 19V5h8a5 5 0 0 1 0 10H9l8 4"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}
function IconButton({
  label,
  icon: Icon,
  active = false,
  onClick,
}: {
  label: string;
  icon: LucideIcon;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      className={`icon-button ${active ? 'active' : ''}`}
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
    >
      <Icon size={17} strokeWidth={1.7} />
    </button>
  );
}
function PageHeading({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description: string;
}) {
  return (
    <div className="page-heading">
      <div className="eyebrow">
        <span />
        {eyebrow}
      </div>
      <h1>{title}</h1>
      <p>{description}</p>
    </div>
  );
}
function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="page-empty">
      <span className="empty-state-icon">
        <Icon size={30} strokeWidth={1.3} />
      </span>
      <h2>{title}</h2>
      <p>{description}</p>
      {action}
    </div>
  );
}
function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="notice">
      <CircleHelp size={15} />
      <p>{children}</p>
    </div>
  );
}
function SettingRow({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <div className="setting-row">
      <Icon size={18} />
      <div>
        <strong>{title}</strong>
        <p>{description}</p>
      </div>
      {children}
    </div>
  );
}
function Toggle({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: () => void;
}) {
  return (
    <button
      role="switch"
      aria-label={label}
      aria-checked={value}
      className={`toggle ${value ? 'on' : ''}`}
      onClick={onChange}
    >
      <span />
    </button>
  );
}

const emptyInput: WorkspaceInput = {
  name: '',
  host: '',
  username: '',
  port: '22',
  directory: '',
};
function WorkspaceDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
}) {
  const [input, setInput] = useState<WorkspaceInput>(emptyInput);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const addWorkspace = useAppStore((s) => s.addWorkspace);
  useEffect(() => {
    if (open) {
      setInput(emptyInput);
      setError('');
    }
  }, [open]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const issue = validateWorkspace(input);
    if (issue) {
      setError(issue);
      return;
    }
    setSaving(true);
    try {
      addWorkspace(input);
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : '无法保存配置。');
    } finally {
      setSaving(false);
    }
  };
  const field = (
    key: keyof WorkspaceInput,
    label: string,
    placeholder: string,
  ) => (
    <label className="form-field" key={key}>
      {label}
      <input
        required
        value={input[key]}
        placeholder={placeholder}
        maxLength={key === 'directory' ? 4096 : 255}
        onChange={(e) => {
          setInput((v) => ({ ...v, [key]: e.target.value }));
          setError('');
        }}
        inputMode={key === 'port' ? 'numeric' : undefined}
        autoComplete="off"
      />
    </label>
  );
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog-content">
          <div className="dialog-icon">
            <FolderOpen size={24} />
          </div>
          <Dialog.Title>为项目创建一个空间</Dialog.Title>
          <Dialog.Description>
            保存主机和远程目录，随时回到你的开发上下文。
          </Dialog.Description>
          <Dialog.Close asChild>
            <button
              className="dialog-close icon-button"
              aria-label="关闭创建工作区"
            >
              <X size={18} />
            </button>
          </Dialog.Close>
          <form onSubmit={submit}>
            {field('name', '工作区名称', '例如：我的研究项目')}
            {field(
              'host',
              'SSH 主机 / Tailscale 地址',
              '例如：dev-server 或 100.x.x.x',
            )}
            <div className="form-columns">
              {field('username', 'SSH 用户名', '例如：ubuntu')}
              {field('port', '端口', '22')}
            </div>
            {field('directory', '远程目录', '/home/ubuntu/project')}
            <p className="form-note">
              <ShieldCheck size={14} />
              仅保存本地配置。此版本不会连接服务器或验证远程路径。
            </p>
            {error && (
              <p role="alert" className="form-error">
                {error}
              </p>
            )}
            <div className="dialog-actions">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
              >
                取消
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? (
                  <LoaderCircle size={15} className="animate-spin" />
                ) : (
                  <Plus size={15} />
                )}
                创建工作区
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
