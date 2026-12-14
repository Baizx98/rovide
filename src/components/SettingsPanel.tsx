import { t, ui } from '../lib/i18n';
import { DirectoryChoice, Studio } from './Studio';
import {
  durationStyles,
  formatDuration,
  type DurationStyle,
} from '../lib/ui-format';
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
  Activity,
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
    icon: Activity,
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
  initialSection = 'theme',
  onClose,
  inventory,
}: {
  open: boolean;
  initialSection?: string;
  onClose: () => void;
  inventory?: HostInventory;
}) {
  const [section, setSection] = useState(initialSection);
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
      'color style palette theme dark light 模板 颜色 配色 深色 浅色 布局 紧凑 舒展',
    general:
      'directory folder path 默认 工作目录 路径 language host grid list layout logs 语言 主机 网格 列表 布局 日志',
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
      restoreTerminal
      className="studio-dialog"
      title={ui('Settings', '设置')}
      description={ui('Rovide preferences', 'Rovide 偏好设置')}
      open={open}
      onClose={onClose}
    >
      <div className="studio-shell">
        <nav aria-label={t('设置分类')}>
          <div className="studio-brand">
            <Settings2 size={18} />
            {ui('Settings', '设置')}
          </div>
          <label className="studio-search">
            <Search size={16} aria-hidden="true" />
            <input
              value={search}
              onKeyDown={(e) => {
                if (
                  e.key === 'Enter' &&
                  results[0] &&
                  !e.nativeEvent.isComposing
                )
                  selectSection(results[0].id);
              }}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={ui('Search settings', '搜索设置')}
              aria-label={ui('Search settings', '搜索设置')}
            />
          </label>
          {orderedGroups.map((g) => (
            <button
              key={g.id}
              className={section === g.id ? 'selected' : ''}
              aria-current={section === g.id ? 'page' : undefined}
              onClick={() => selectSection(g.id)}
            >
              <g.icon size={16} />
              <span>{t(g.label)}</span>
            </button>
          ))}
        </nav>
        <main>
          <header>
            <h2>
              {search.trim()
                ? ui('Search results', '搜索结果')
                : t(group.label)}
            </h2>
            <small>{ui('Changes save automatically', '自动保存更改')}</small>
          </header>
          <div className="studio-scroll" key={section}>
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
                      title={ui('Default folder', '默认工作目录')}
                      description={ui(
                        'New local shells and agent sessions',
                        '用于新的本地终端和 Agent 会话',
                      )}
                    >
                      <DirectoryChoice />
                    </Row>
                    <Row title={t('界面语言')}>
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
                    <Row title={t('恢复侧栏宽度')}>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          prefs.set({
                            vaultWidth: 220,
                            sftpWidth: 300,
                          })
                        }
                      >
                        <RotateCcw size={13} />
                        {t('重置布局')}
                      </Button>
                    </Row>
                  </>
                )}
                {section === 'status' && (
                  <div className="status-settings">
                    <div
                      className="bar-demo"
                      data-density={prefs.statusDensity}
                      data-look={prefs.statusAppearance}
                    >
                      <span>
                        <Activity size={14} /> {ui('Sessions', '会话')}
                      </span>
                      {prefs.statusProject && (
                        <span>
                          {prefs.statusShowHostAddress
                            ? 'dev@lab.example.org'
                            : 'Lab'}
                        </span>
                      )}
                      {prefs.statusCwd && <span>~/project</span>}
                      <i />
                      {prefs.statusDuration && (
                        <span>
                          {formatDuration(
                            5025,
                            prefs.durationStyle,
                            prefs.language,
                          )}
                        </span>
                      )}
                      {prefs.statusMonitor && (
                        <span>{prefs.statusShowLabels ? 'CPU ' : ''}24%</span>
                      )}
                      {prefs.statusClock && (
                        <span>
                          {new Date(2026, 1, 1, 16, 30, 8).toLocaleTimeString(
                            prefs.language,
                            {
                              hour: '2-digit',
                              minute: '2-digit',
                              second: prefs.statusClockFormat.endsWith(
                                'seconds',
                              )
                                ? '2-digit'
                                : undefined,
                              hour12: prefs.statusClockFormat.startsWith('12h'),
                            },
                          )}
                        </span>
                      )}
                    </div>
                    <section className="settings-group">
                      <header>
                        <h3>{ui('Presentation', '外观与布局')}</h3>
                      </header>
                      <Row title={ui('Visual treatment', '显示样式')}>
                        <div className="mode-toggle">
                          {(['pills', 'minimal'] as const).map((v) => (
                            <button
                              key={v}
                              aria-pressed={prefs.statusAppearance === v}
                              onClick={() => prefs.set({ statusAppearance: v })}
                            >
                              {v === 'pills'
                                ? ui('Grouped', '分组')
                                : ui('Minimal', '极简')}
                            </button>
                          ))}
                        </div>
                      </Row>
                      <Row title={ui('Density', '信息密度')}>
                        <div className="mode-toggle">
                          {(['compact', 'comfortable'] as const).map((v) => (
                            <button
                              key={v}
                              aria-pressed={prefs.statusDensity === v}
                              onClick={() => prefs.set({ statusDensity: v })}
                            >
                              {v === 'compact'
                                ? ui('Compact', '紧凑')
                                : ui('Comfortable', '舒适')}
                            </button>
                          ))}
                        </div>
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
                            'statusShowHostAddress',
                            ui('Show host address', '显示主机地址'),
                            ui(
                              'Include the active host address in the context chip.',
                              '在当前连接旁显示主机地址。',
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
                            'Status items open the connection and resource overview.',
                            '点击状态栏可打开连接与资源概览。',
                          )}
                        </p>
                      </header>
                      {(
                        [
                          ['statusProject', ui('Connection', '连接')],
                          ['statusCwd', t('当前目录')],
                          [
                            'statusMonitor',
                            ui('Live host resources', '主机实时资源'),
                          ],
                          ['statusDuration', ui('Connection time', '连接时长')],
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
                            'Samples the active SSH host or the session selected in the overview.',
                            '采集当前 SSH 终端或概览中所选会话的资源。',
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
                    <Row title={t('字体')}>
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
                  </>
                )}
                {section === 'theme' && <Studio />}
                {section === 'sync' && open && <WebDavSettings />}
                {section === 'about' && (
                  <div className="settings-about">
                    <img src="/rovide.svg?v=blue-20261103" alt="Rovide" />
                    <h3>Rovide</h3>
                    <p>
                      {ui(
                        'Terminal, host management, and SFTP',
                        '终端、主机管理与 SFTP',
                      )}
                    </p>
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
        </main>
      </div>
    </Modal>
  );
}
