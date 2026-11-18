import { t, ui } from '../lib/i18n';
import { bundledThemes } from '../lib/bundled-themes';
import {
  durationStyles,
  formatDuration,
  type DurationStyle,
} from '../lib/ui-format';
import { interfaceStyles, resolveInterfaceStyle } from '../lib/ui-appearance';
import { terminalPalettes } from '../lib/terminal-appearance';
import { useState, type ReactNode } from 'react';
import {
  Settings2,
  Terminal,
  Folder,
  Palette,
  Cloud,
  Info,
  RotateCcw,
  Search,
  Check,
} from 'lucide-react';
import { Modal } from './Modal';
import { Select } from './ui/Select';
import { Button } from './ui/button';
import { WebDavSettings } from './WebDavSettings';
import { usePreferences } from '../lib/ui-store';
import type { HostInventory } from '../lib/backend';
const groups = [
  {
    id: 'general',
    label: '通用',
    icon: Settings2,
    description: '日常行为、记录与布局',
  },
  {
    id: 'terminal',
    label: '终端',
    icon: Terminal,
    description: '字体、光标与回滚缓冲区',
  },
  {
    id: 'sftp',
    label: 'SFTP',
    icon: Folder,
    description: '文件显示与终端焦点跟随',
  },
  {
    id: 'theme',
    label: '主题与外观',
    icon: Palette,
    description: '终端配色和界面外观',
  },
  {
    id: 'sync',
    label: '账户与同步',
    icon: Cloud,
    description: 'WebDAV 服务与安全存储',
  },
  {
    id: 'status',
    label: '状态栏',
    icon: Settings2,
    description: '选择状态栏组件与时长显示',
  },
  { id: 'about', label: '关于', icon: Info, description: 'Rovide 与本机配置' },
];
function Row({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <div className="settings-row">
      <div>
        <strong>{title}</strong>
        {description && <p>{description}</p>}
      </div>
      <div className="settings-control">{children}</div>
    </div>
  );
}
export function SettingsPanel({
  open,
  onClose,
  inventory,
  onTerminalSpan,
}: {
  open: boolean;
  onClose: () => void;
  inventory?: HostInventory;
  onTerminalSpan: (wide: boolean) => void;
}) {
  const [section, setSection] = useState('theme');
  const prefs = usePreferences();
  const [search, setSearch] = useState('');
  const orderedGroups = [
    'theme',
    'general',
    'terminal',
    'sftp',
    'status',
    'sync',
    'about',
  ].map((id) => groups.find((g) => g.id === id)!);
  const keywords: Record<string, string> = {
    theme:
      'color style glass material palette theme dark light 毛玻璃 拟物 扁平 科技 配色 深色 浅色',
    general:
      'language host grid list layout logs 语言 主机 网格 列表 布局 日志',
    terminal: 'font size cursor scrollback 字体 字号 行高 光标 回滚',
    sftp: 'files hidden directory follow 文件 隐藏 目录 跟随',
    status: 'duration clock monitor 时长 秒数 监控 状态',
    sync: 'webdav account password server 账户 密码 同步 服务器',
    about: 'version configuration path 版本 配置 路径',
  };
  const results = orderedGroups.filter((g) =>
    (t(g.label) + ' ' + t(g.description) + ' ' + keywords[g.id])
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  const selectSection = (id: string) => {
    setSection(id);
    setSearch('');
  };
  const selectedPalette =
    prefs.palette === 'default'
      ? terminalPalettes[prefs.terminalTheme === 'dark' ? 'dark' : 'light']
      : bundledThemes[prefs.palette];

  const durationNames: Record<DurationStyle, string> = {
    'units-seconds': ui('Units with seconds', '单位时长 · 含秒'),
    'units-minutes': ui('Units without seconds', '单位时长 · 不含秒'),
    'clock-seconds': ui('Clock with seconds', '时钟时长 · 含秒'),
    'clock-minutes': ui('Clock without seconds', '时钟时长 · 不含秒'),
    'days-clock': ui('Days and clock', '天数与时钟'),
    compact: ui('Two largest units', '精简双单位'),
    verbose: ui('Full text', '完整文字'),
    'total-minutes': ui('Total minutes', '累计分钟'),
    'total-seconds': ui('Total seconds', '累计秒数'),
  };
  const group = groups.find((g) => g.id === section)!;
  return (
    <Modal
      className="settings-panel-dialog"
      title={ui('Settings', '设置')}
      description={ui('Rovide preferences', 'Rovide 偏好设置')}
      open={open}
      onClose={onClose}
    >
      <div className="settings-panel-layout">
        <nav aria-label={t('设置分类')}>
          <div className="settings-brand">
            <Settings2 size={18} />
            {ui('Settings', '设置')}
          </div>
          <label className="settings-search">
            <Search size={16} aria-hidden="true" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={ui('Search settings', '搜索设置')}
              aria-label={ui('Search settings', '搜索设置')}
            />
          </label>
          <span className="settings-nav-caption">
            {ui('PERSONALIZE YOUR WORKSPACE', '个性化工作空间')}
          </span>
          {orderedGroups.map((g) => (
            <button
              key={g.id}
              className={section === g.id ? 'selected' : ''}
              aria-current={section === g.id ? 'page' : undefined}
              onClick={() => selectSection(g.id)}
            >
              <g.icon size={16} />
              <span>
                {t(g.label)}
                <small>{t(g.description)}</small>
              </span>
            </button>
          ))}
        </nav>
        <main>
          <header>
            <div className="settings-eyebrow">
              Rovide / {ui('Preferences', '偏好设置')}
            </div>
            <h2>
              {search.trim()
                ? ui('Search results', '搜索结果')
                : t(group.label)}
            </h2>
            <p>{t(group.description)}</p>
          </header>
          <div className="settings-section-scroll" key={section}>
            {search.trim() ? (
              <div className="settings-search-results">
                {results.length ? (
                  results.map((g) => (
                    <button key={g.id} onClick={() => selectSection(g.id)}>
                      <g.icon size={20} aria-hidden="true" />
                      <span>
                        <strong>{t(g.label)}</strong>
                        <small>{t(g.description)}</small>
                      </span>
                    </button>
                  ))
                ) : (
                  <p>
                    {ui(
                      'No matching settings. Try theme, font, or WebDAV.',
                      '没有匹配项，试试主题、字体或 WebDAV。',
                    )}
                  </p>
                )}
              </div>
            ) : (
              <>
                {section === 'general' && (
                  <>
                    <Row
                      title={t('界面语言')}
                      description={t('选择 Rovide 界面显示语言。')}
                    >
                      <Select
                        label={t('界面语言')}
                        value={prefs.language}
                        onChange={(language) =>
                          prefs.set({
                            language: language === 'zh-CN' ? 'zh-CN' : 'en',
                          })
                        }
                        options={[
                          { value: 'en', label: 'English' },
                          { value: 'zh-CN', label: '简体中文' },
                        ]}
                      />
                    </Row>
                    <Row
                      title={t('记录连接与传输事件')}
                      description={t('只记录状态和操作结果，不保存终端输出。')}
                    >
                      <input
                        aria-label={t('记录连接事件')}
                        role="switch"
                        type="checkbox"
                        checked={prefs.logsEnabled}
                        onChange={(e) =>
                          prefs.set({ logsEnabled: e.target.checked })
                        }
                      />
                    </Row>
                    <Row title={t('Host 默认展示')}>
                      <Select
                        label={t('Host 默认展示')}
                        value={prefs.hostView}
                        onChange={(v) =>
                          prefs.set({ hostView: v as 'grid' | 'list' })
                        }
                        options={[
                          { value: 'grid', label: ui('Grid', '网格') },
                          { value: 'list', label: ui('List', '列表') },
                        ]}
                      />
                    </Row>
                    <Row title={t('工作台终端宽度')}>
                      <Select
                        label={t('工作台终端宽度')}
                        value={prefs.terminalWide ? 'wide' : 'chat'}
                        onChange={(v) => onTerminalSpan(v === 'wide')}
                        options={[
                          { value: 'wide', label: t('聊天与文件区') },
                          { value: 'chat', label: t('仅聊天区') },
                        ]}
                      />
                    </Row>
                    <Row title={t('恢复侧栏宽度')}>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          prefs.set({
                            sidebarWidth: 246,
                            vaultWidth: 220,
                            sftpWidth: 300,
                          })
                        }
                      >
                        <RotateCcw size={13} />
                        {t('重置布局')}
                      </Button>
                    </Row>
                    <div className="settings-example">
                      <span>{t('规划示例')}</span>
                      <strong>{t('启动时检查更新')}</strong>
                      <p>{t('尚未接入更新服务，此项不可操作。')}</p>
                      <input
                        type="checkbox"
                        disabled
                        aria-label={t('启动检查更新（示例）')}
                      />
                    </div>
                  </>
                )}
                {section === 'status' && (
                  <div className="status-settings">
                    <div
                      className="status-preview"
                      aria-label={ui('Status bar preview', '状态栏预览')}
                      data-density={prefs.statusDensity}
                      data-appearance={prefs.statusAppearance}
                    >
                      <small>{ui('LIVE PREVIEW', '即时预览')}</small>
                      <div>
                        <span>
                          <i className="status-dot" data-state="connected" />{' '}
                          SSH Vault
                        </span>
                        <span>2 {ui('hosts', '台主机')}</span>
                        <span>
                          {formatDuration(
                            5025,
                            prefs.durationStyle,
                            prefs.language,
                          )}
                        </span>
                      </div>
                    </div>
                    <section className="settings-group">
                      <header>
                        <h3>{ui('Presentation', '外观与布局')}</h3>
                        <p>
                          {ui(
                            'Tune the bar to your workflow.',
                            '调整状态栏的信息密度和视觉表现。',
                          )}
                        </p>
                      </header>
                      <Row title={ui('Visual treatment', '显示样式')}>
                        <Select
                          label={ui('Status bar appearance', '状态栏显示样式')}
                          value={prefs.statusAppearance}
                          onChange={(v) =>
                            prefs.set({
                              statusAppearance: v as 'pills' | 'minimal',
                            })
                          }
                          options={[
                            {
                              value: 'pills',
                              label: ui('Soft capsules', '柔和胶囊'),
                            },
                            {
                              value: 'minimal',
                              label: ui('Minimal', '轻量文字'),
                            },
                          ]}
                        />
                      </Row>
                      <Row title={ui('Density', '信息密度')}>
                        <Select
                          label={ui('Status bar density', '状态栏信息密度')}
                          value={prefs.statusDensity}
                          onChange={(v) =>
                            prefs.set({
                              statusDensity: v as 'compact' | 'comfortable',
                            })
                          }
                          options={[
                            { value: 'compact', label: ui('Compact', '紧凑') },
                            {
                              value: 'comfortable',
                              label: ui('Comfortable', '舒适'),
                            },
                          ]}
                        />
                      </Row>
                      {(
                        [
                          [
                            'statusShowLabels',
                            ui('Show text labels', '显示文字标签'),
                            ui(
                              'Keep labels beside status icons.',
                              '在图标旁显示说明文字。',
                            ),
                          ],
                          [
                            'statusShowIdle',
                            ui('Show inactive services', '显示空闲服务'),
                            ui(
                              'Include Agent offline and SFTP idle.',
                              '显示未连接的 Agent 和空闲的 SFTP。',
                            ),
                          ],
                          [
                            'statusShowHostAddress',
                            ui('Show host address', '显示主机地址'),
                            ui(
                              'Include the active host address in the context chip.',
                              '在当前连接旁显示主机地址。',
                            ),
                          ],
                          [
                            'statusDetailed',
                            ui('Expanded detail cards', '丰富详情卡片'),
                            ui(
                              'Show connection metadata and recent operation history.',
                              '展示连接元数据与最近操作记录。',
                            ),
                          ],
                        ] as const
                      ).map(([key, label, description]) => (
                        <Row key={key} title={label} description={description}>
                          <input
                            type="checkbox"
                            role="switch"
                            aria-label={label}
                            checked={prefs[key]}
                            onChange={(e) =>
                              prefs.set({ [key]: e.target.checked })
                            }
                          />
                        </Row>
                      ))}
                    </section>
                    <section className="settings-group">
                      <header>
                        <h3>{ui('Time display', '时间显示')}</h3>
                        <p>
                          {ui(
                            'Choose one format, including its precision.',
                            '用一个选项同时决定格式与是否显示秒。',
                          )}
                        </p>
                      </header>
                      <Row
                        title={ui('Elapsed time format', '运行时长格式')}
                        description={ui(
                          'Applies to the status bar and session detail cards.',
                          '同步应用于状态栏和会话详情卡片。',
                        )}
                      >
                        <Select
                          label={ui('Elapsed time format', '运行时长格式')}
                          value={prefs.durationStyle}
                          onChange={(v) =>
                            prefs.set({ durationStyle: v as DurationStyle })
                          }
                          options={durationStyles.map((value) => ({
                            value,
                            label:
                              durationNames[value] +
                              ' · ' +
                              formatDuration(93784, value, prefs.language),
                          }))}
                        />
                      </Row>
                      <div className="duration-preview">
                        <span>
                          {ui(
                            'Example · 1 day, 2 hours, 3 minutes, 4 seconds',
                            '示例 · 1 天 2 小时 3 分 4 秒',
                          )}
                        </span>
                        <code>
                          {formatDuration(
                            93784,
                            prefs.durationStyle,
                            prefs.language,
                          )}
                        </code>
                      </div>
                      <Row title={ui('Local clock', '本地时钟')}>
                        <input
                          type="checkbox"
                          role="switch"
                          aria-label={ui('Local clock', '本地时钟')}
                          checked={prefs.statusClock}
                          onChange={(e) =>
                            prefs.set({ statusClock: e.target.checked })
                          }
                        />
                      </Row>
                      {prefs.statusClock && (
                        <Row title={ui('Clock format', '时钟格式')}>
                          <Select
                            label={ui('Clock format', '时钟格式')}
                            value={prefs.statusClockFormat}
                            onChange={(v) =>
                              prefs.set({
                                statusClockFormat:
                                  v as typeof prefs.statusClockFormat,
                              })
                            }
                            options={[
                              { value: '24h', label: '14:30' },
                              { value: '24h-seconds', label: '14:30:45' },
                              { value: '12h', label: '2:30 PM' },
                              { value: '12h-seconds', label: '2:30:45 PM' },
                            ]}
                          />
                        </Row>
                      )}
                    </section>
                    <section className="settings-group">
                      <header>
                        <h3>{ui('Visible items', '显示内容')}</h3>
                        <p>
                          {ui(
                            'Every visible item opens its detail card.',
                            '点击状态栏项目可打开相应的详情卡片。',
                          )}
                        </p>
                      </header>
                      {(
                        [
                          ['statusProject', t('项目与连接')],
                          ['statusCwd', t('当前目录')],
                          ['statusMonitor', t('监视器')],
                          ['statusSessions', t('连接与终端数量')],
                          ['statusDuration', t('终端时长')],
                          ['statusAgent', t('Agent 状态')],
                          ['statusSftp', t('SFTP 状态')],
                          ['statusTerminalLayout', t('终端布局')],
                          ['statusErrors', t('错误提示')],
                        ] as const
                      ).map(([key, label]) => (
                        <Row key={key} title={label}>
                          <input
                            type="checkbox"
                            role="switch"
                            aria-label={label}
                            checked={prefs[key]}
                            onChange={(e) =>
                              prefs.set({ [key]: e.target.checked })
                            }
                          />
                        </Row>
                      ))}
                    </section>
                    <section className="settings-group">
                      <header>
                        <h3>{ui('Resource monitoring', '资源监控')}</h3>
                        <p>
                          {ui(
                            'Sampling runs only while the monitor card is open.',
                            '仅在打开资源卡片时采集数据。',
                          )}
                        </p>
                      </header>
                      <Row title={ui('Refresh interval', '刷新间隔')}>
                        <Select
                          label={ui('Monitor refresh interval', '监控刷新间隔')}
                          value={String(prefs.monitorInterval)}
                          onChange={(v) =>
                            prefs.set({
                              monitorInterval: Number(v) as 3 | 5 | 10 | 30,
                            })
                          }
                          options={[3, 5, 10, 30].map((n) => ({
                            value: String(n),
                            label: n + ui(' seconds', ' 秒'),
                          }))}
                        />
                      </Row>
                      <Row title={ui('Trend charts', '趋势图')}>
                        <input
                          type="checkbox"
                          role="switch"
                          aria-label={ui('Trend charts', '趋势图')}
                          checked={prefs.monitorHistory}
                          onChange={(e) =>
                            prefs.set({ monitorHistory: e.target.checked })
                          }
                        />
                      </Row>
                    </section>
                  </div>
                )}
                {section === 'terminal' && (
                  <>
                    <Row
                      title={t('字体')}
                      description={t('使用系统已有字体，不会安装字体。')}
                    >
                      <Select
                        label={t('终端字体')}
                        value={prefs.fontFamily}
                        onChange={(v) => prefs.set({ fontFamily: v })}
                        options={[
                          {
                            value:
                              '"MesloLGS NF", "CaskaydiaCove Nerd Font", "JetBrainsMono Nerd Font", "Cascadia Mono", Consolas, monospace',
                            label: 'Nerd Font / System fallback',
                          },
                          {
                            value: '"Cascadia Mono", Consolas, monospace',
                            label: 'Cascadia Mono',
                          },
                          { value: 'Consolas, monospace', label: 'Consolas' },
                          { value: 'monospace', label: 'System monospace' },
                        ]}
                      />
                    </Row>
                    <Row title={t('字号')}>
                      <Select
                        label={t('终端字号')}
                        value={String(prefs.fontSize)}
                        onChange={(v) => prefs.set({ fontSize: +v })}
                        options={[11, 12, 13, 14, 15, 16, 18, 20].map((n) => ({
                          value: String(n),
                          label: n + ' px',
                        }))}
                      />
                    </Row>
                    <Row title={t('行高')}>
                      <Select
                        label={t('终端行高')}
                        value={String(prefs.lineHeight)}
                        onChange={(v) => prefs.set({ lineHeight: +v })}
                        options={[1, 1.2, 1.4, 1.6, 1.8].map((n) => ({
                          value: String(n),
                          label: String(n),
                        }))}
                      />
                    </Row>
                    <Row title={t('光标闪烁')}>
                      <input
                        role="switch"
                        aria-label={t('光标闪烁')}
                        type="checkbox"
                        checked={prefs.cursorBlink}
                        onChange={(e) =>
                          prefs.set({ cursorBlink: e.target.checked })
                        }
                      />
                    </Row>
                    <Row
                      title={t('回滚行数')}
                      description={t('减少此值会丢弃超出的旧终端输出。')}
                    >
                      <Select
                        label={t('终端回滚行数')}
                        value={String(prefs.scrollback)}
                        onChange={(v) => prefs.set({ scrollback: +v })}
                        options={[1000, 5000, 10000, 20000].map((n) => ({
                          value: String(n),
                          label: n.toLocaleString() + ' lines',
                        }))}
                      />
                    </Row>
                  </>
                )}
                {section === 'sftp' && (
                  <>
                    <Row title={t('显示隐藏文件')}>
                      <input
                        role="switch"
                        aria-label={t('显示隐藏文件')}
                        type="checkbox"
                        checked={prefs.sftpShowHidden}
                        onChange={(e) =>
                          prefs.set({ sftpShowHidden: e.target.checked })
                        }
                      />
                    </Row>
                    <Row title={t('文件夹优先')}>
                      <input
                        role="switch"
                        aria-label={t('文件夹优先')}
                        type="checkbox"
                        checked={prefs.sftpDirectoriesFirst}
                        onChange={(e) =>
                          prefs.set({ sftpDirectoriesFirst: e.target.checked })
                        }
                      />
                    </Row>
                    <Row
                      title={t('跟随终端焦点')}
                      description={t(
                        '切换到对应连接，并使用终端报告的工作目录。',
                      )}
                    >
                      <input
                        role="switch"
                        aria-label={t('跟随终端焦点')}
                        type="checkbox"
                        checked={prefs.sftpFollowFocus}
                        onChange={(e) =>
                          prefs.set({ sftpFollowFocus: e.target.checked })
                        }
                      />
                    </Row>
                    <div className="settings-example">
                      <span>{t('规划示例')}</span>
                      <strong>{t('并行传输数')}</strong>
                      <p>{t('后续接入传输队列后开放，此处仅预留设计。')}</p>
                      <input
                        disabled
                        value="3"
                        readOnly
                        aria-label={t('并行传输数（示例）')}
                      />
                    </div>
                  </>
                )}
                {section === 'theme' && (
                  <>
                    <div
                      className="appearance-live-preview"
                      aria-label={ui('Live appearance preview', '外观即时预览')}
                    >
                      <div className="appearance-preview-bar">
                        <span className="preview-dots">
                          <i />
                          <i />
                          <i />
                        </span>
                        <span>Rovide</span>
                        <span>{ui('Live preview', '即时预览')}</span>
                      </div>
                      <div className="appearance-preview-body">
                        <aside>
                          <span className="preview-nav-active">SSH Vault</span>
                          <span>Workspace</span>
                          <span>SFTP</span>
                        </aside>
                        <div>
                          <span className="preview-session">~/workspace</span>
                          <p>
                            <span>$</span> ssh workspace
                          </p>
                          <p className="preview-success">
                            {ui(
                              'Connected. Your workspace is ready.',
                              '已连接，工作空间已就绪。',
                            )}
                          </p>
                          <p>
                            <span>❯</span> <i className="preview-caret" />
                          </p>
                        </div>
                      </div>
                    </div>
                    <div className="settings-block-heading">
                      <h3>{ui('Interface style', '界面风格')}</h3>
                      <p>
                        {ui(
                          'Choose the shape, texture, and depth of your workspace.',
                          '选择工作空间的形状、材质与层次。',
                        )}
                      </p>
                    </div>
                    <div className="interface-style-grid">
                      {interfaceStyles.map((style) => (
                        <button
                          key={style.id}
                          className="interface-style-option"
                          data-preview-style={style.id}
                          aria-pressed={
                            resolveInterfaceStyle(prefs.interfaceStyle) ===
                            style.id
                          }
                          onClick={() =>
                            prefs.set({ interfaceStyle: style.id })
                          }
                        >
                          <div className="style-sample" aria-hidden="true">
                            <span />
                            <div>
                              <i />
                              <i />
                              <b />
                            </div>
                          </div>
                          <strong>
                            {ui(style.name, style.chinese)}
                            {resolveInterfaceStyle(prefs.interfaceStyle) ===
                              style.id && (
                              <Check size={14} aria-hidden="true" />
                            )}
                          </strong>
                          <small>{ui(style.detail, style.description)}</small>
                        </button>
                      ))}
                    </div>
                    <div className="settings-block-heading">
                      <h3>{ui('Color palette', '颜色配色')}</h3>
                      <p>
                        {ui(
                          'Independent of interface style. Applies to the app, terminal, and editor.',
                          '配色独立于界面风格，同时应用于界面、终端与编辑器。',
                        )}
                      </p>
                    </div>
                    <Row
                      title={ui('Default color mode', '默认明暗模式')}
                      description={ui(
                        'Selecting a mode activates the default Rovide palette.',
                        '选择明暗模式时应用默认 Rovide 配色。',
                      )}
                    >
                      <Select
                        label={ui('Default color mode', '默认明暗模式')}
                        value={prefs.terminalTheme}
                        onChange={(value) =>
                          prefs.set({
                            terminalTheme: value as 'auto' | 'light' | 'dark',
                            palette: 'default',
                          })
                        }
                        options={[
                          { value: 'auto', label: t('跟随应用主题') },
                          { value: 'light', label: ui('Light', '浅色') },
                          { value: 'dark', label: ui('Dark', '深色') },
                        ]}
                      />
                    </Row>
                    <div className="palette-option-grid">
                      {(['light', 'dark'] as const).map((mode) => (
                        <button
                          key={mode}
                          className="palette-option"
                          aria-pressed={
                            prefs.palette === 'default' &&
                            (prefs.terminalTheme === mode ||
                              (mode === 'light' &&
                                prefs.terminalTheme === 'auto'))
                          }
                          onClick={() =>
                            prefs.set({
                              palette: 'default',
                              terminalTheme: mode,
                            })
                          }
                        >
                          <span
                            className="palette-swatches"
                            style={{
                              background: terminalPalettes[mode].background,
                            }}
                          >
                            {[
                              terminalPalettes[mode].foreground,
                              terminalPalettes[mode].blue,
                              terminalPalettes[mode].green,
                              terminalPalettes[mode].magenta,
                            ].map((color, i) => (
                              <i key={i} style={{ background: color }} />
                            ))}
                          </span>
                          <strong>
                            {mode === 'light'
                              ? ui('Rovide Light', 'Rovide 浅色')
                              : ui('Rovide Dark', 'Rovide 深色')}
                          </strong>
                        </button>
                      ))}
                      {Object.entries(bundledThemes).map(([id, palette]) => (
                        <button
                          key={id}
                          className="palette-option"
                          aria-pressed={prefs.palette === id}
                          onClick={() =>
                            prefs.set({ palette: id as typeof prefs.palette })
                          }
                        >
                          <span
                            className="palette-swatches"
                            style={{ background: palette.background }}
                          >
                            {[
                              palette.foreground,
                              palette.blue,
                              palette.green,
                              palette.magenta,
                            ].map((color, i) => (
                              <i key={i} style={{ background: color }} />
                            ))}
                          </span>
                          <strong>{palette.label}</strong>
                        </button>
                      ))}
                    </div>
                    <div className="settings-selection-note">
                      <Check size={14} />
                      {ui('Applied instantly', '已即时应用')} ·{' '}
                      {selectedPalette.background.toUpperCase()}
                    </div>
                  </>
                )}
                {section === 'sync' && open && <WebDavSettings />}
                {section === 'about' && (
                  <div className="settings-about">
                    <img src="/rovide.svg?v=blue-20261103" alt="Rovide" />
                    <h3>Rovide</h3>
                    <p>Remote-first · Agent-native workspace</p>
                    <dl>
                      <dt>{ui('Version', '版本')}</dt>
                      <dd>0.1.0</dd>
                      <dt>{ui('Configuration', '配置目录')}</dt>
                      <dd>{inventory?.appConfigPath ?? '~/.rovide'}</dd>
                      <dt>{ui('Key Vault', '密钥库')}</dt>
                      <dd>{inventory?.keyDirectory ?? '~/.rovide/ssh/keys'}</dd>
                    </dl>
                  </div>
                )}
              </>
            )}
          </div>
          <footer>
            <span className="settings-saved-dot" />
            {ui(
              'Preferences save automatically. Account changes have a separate Save button.',
              '偏好自动保存，账户修改请使用账户页的保存按钮。',
            )}
          </footer>
        </main>
      </div>
    </Modal>
  );
}
