import { bundledThemes } from '../lib/bundled-themes';
import { useState, type ReactNode } from 'react';
import {
  Settings2,
  Terminal,
  Folder,
  Palette,
  Cloud,
  Info,
  RotateCcw,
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
    label: 'Terminal',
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
  const [section, setSection] = useState('general');
  const prefs = usePreferences();
  const group = groups.find((g) => g.id === section)!;
  return (
    <Modal
      className="settings-panel-dialog"
      title="Settings"
      description="Rovide preferences"
      open={open}
      onClose={onClose}
    >
      <div className="settings-panel-layout">
        <nav aria-label="设置分类">
          <div className="settings-brand">
            <Settings2 size={18} />
            Settings
          </div>
          {groups.map((g) => (
            <button
              key={g.id}
              className={section === g.id ? 'selected' : ''}
              onClick={() => setSection(g.id)}
            >
              <g.icon size={16} />
              {g.label}
            </button>
          ))}
        </nav>
        <main>
          <header>
            <h2>{group.label}</h2>
            <p>{group.description}</p>
          </header>
          <div className="settings-section-scroll">
            {section === 'general' && (
              <>
                <Row
                  title="记录连接与传输事件"
                  description="只记录状态和操作结果，不保存终端输出。"
                >
                  <input
                    aria-label="记录连接事件"
                    role="switch"
                    type="checkbox"
                    checked={prefs.logsEnabled}
                    onChange={(e) =>
                      prefs.set({ logsEnabled: e.target.checked })
                    }
                  />
                </Row>
                <Row title="Host 默认展示">
                  <Select
                    label="Host 默认展示"
                    value={prefs.hostView}
                    onChange={(v) =>
                      prefs.set({ hostView: v as 'grid' | 'list' })
                    }
                    options={[
                      { value: 'grid', label: 'Grid' },
                      { value: 'list', label: 'List' },
                    ]}
                  />
                </Row>
                <Row title="工作台终端宽度">
                  <Select
                    label="工作台终端宽度"
                    value={prefs.terminalWide ? 'wide' : 'chat'}
                    onChange={(v) => onTerminalSpan(v === 'wide')}
                    options={[
                      { value: 'wide', label: '聊天与文件区' },
                      { value: 'chat', label: '仅聊天区' },
                    ]}
                  />
                </Row>
                <Row title="恢复侧栏宽度">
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
                    重置布局
                  </Button>
                </Row>
                <div className="settings-example">
                  <span>规划示例</span>
                  <strong>启动时检查更新</strong>
                  <p>尚未接入更新服务，此项不可操作。</p>
                  <input
                    type="checkbox"
                    disabled
                    aria-label="启动检查更新（示例）"
                  />
                </div>
              </>
            )}
            {section === 'status' && (
              <>
                <Row title="时长格式">
                  <Select
                    label="时长格式"
                    value={prefs.durationFormat}
                    onChange={(v) =>
                      prefs.set({ durationFormat: v as 'units' | 'clock' })
                    }
                    options={[
                      { value: 'units', label: '1h 24min · s/min/h/d/m/y' },
                      { value: 'clock', label: '12:24:02' },
                    ]}
                  />
                </Row>
                <Row title="显示秒数">
                  <input
                    type="checkbox"
                    role="switch"
                    aria-label="显示秒数"
                    checked={prefs.durationSeconds}
                    onChange={(e) =>
                      prefs.set({ durationSeconds: e.target.checked })
                    }
                  />
                </Row>
                {(
                  [
                    ['statusProject', '项目与连接'],
                    ['statusCwd', '当前目录'],
                    ['statusMonitor', '监视器'],
                    ['statusSessions', '连接与终端数量'],
                    ['statusDuration', '终端时长'],
                    ['statusAgent', 'Agent 状态'],
                    ['statusSftp', 'SFTP 状态'],
                    ['statusTerminalLayout', '终端布局'],
                    ['statusErrors', '错误提示'],
                  ] as const
                ).map(([key, label]) => (
                  <Row key={key} title={label}>
                    <input
                      aria-label={label}
                      type="checkbox"
                      role="switch"
                      checked={prefs[key]}
                      onChange={(e) => prefs.set({ [key]: e.target.checked })}
                    />
                  </Row>
                ))}
              </>
            )}
            {section === 'terminal' && (
              <>
                <Row
                  title="字体"
                  description="使用系统已有字体，不会安装字体。"
                >
                  <Select
                    label="终端字体"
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
                <Row title="字号">
                  <Select
                    label="终端字号"
                    value={String(prefs.fontSize)}
                    onChange={(v) => prefs.set({ fontSize: +v })}
                    options={[11, 12, 13, 14, 15, 16, 18, 20].map((n) => ({
                      value: String(n),
                      label: n + ' px',
                    }))}
                  />
                </Row>
                <Row title="行高">
                  <Select
                    label="终端行高"
                    value={String(prefs.lineHeight)}
                    onChange={(v) => prefs.set({ lineHeight: +v })}
                    options={[1, 1.2, 1.4, 1.6, 1.8].map((n) => ({
                      value: String(n),
                      label: String(n),
                    }))}
                  />
                </Row>
                <Row title="光标闪烁">
                  <input
                    role="switch"
                    aria-label="光标闪烁"
                    type="checkbox"
                    checked={prefs.cursorBlink}
                    onChange={(e) =>
                      prefs.set({ cursorBlink: e.target.checked })
                    }
                  />
                </Row>
                <Row
                  title="回滚行数"
                  description="减少此值会丢弃超出的旧终端输出。"
                >
                  <Select
                    label="终端回滚行数"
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
                <Row title="显示隐藏文件">
                  <input
                    role="switch"
                    aria-label="显示隐藏文件"
                    type="checkbox"
                    checked={prefs.sftpShowHidden}
                    onChange={(e) =>
                      prefs.set({ sftpShowHidden: e.target.checked })
                    }
                  />
                </Row>
                <Row title="文件夹优先">
                  <input
                    role="switch"
                    aria-label="文件夹优先"
                    type="checkbox"
                    checked={prefs.sftpDirectoriesFirst}
                    onChange={(e) =>
                      prefs.set({ sftpDirectoriesFirst: e.target.checked })
                    }
                  />
                </Row>
                <Row
                  title="跟随终端焦点"
                  description="切换到对应连接，并使用终端报告的工作目录。"
                >
                  <input
                    role="switch"
                    aria-label="跟随终端焦点"
                    type="checkbox"
                    checked={prefs.sftpFollowFocus}
                    onChange={(e) =>
                      prefs.set({ sftpFollowFocus: e.target.checked })
                    }
                  />
                </Row>
                <div className="settings-example">
                  <span>规划示例</span>
                  <strong>并行传输数</strong>
                  <p>后续接入传输队列后开放，此处仅预留设计。</p>
                  <input
                    disabled
                    value="3"
                    readOnly
                    aria-label="并行传输数（示例）"
                  />
                </div>
              </>
            )}
            {section === 'theme' && (
              <>
                <Row
                  title="终端配色"
                  description="现有终端立即生效，不会重建连接。"
                >
                  <Select
                    label="终端配色"
                    value={prefs.terminalTheme}
                    onChange={(v) =>
                      prefs.set({
                        terminalTheme: v as 'auto' | 'light' | 'dark',
                        palette: 'default',
                      })
                    }
                    options={[
                      { value: 'auto', label: '跟随应用主题' },
                      { value: 'light', label: 'Light' },
                      { value: 'dark', label: 'Dark' },
                    ]}
                  />
                </Row>
                <div className="theme-preview-grid">
                  {(['light', 'dark'] as const).map((theme) => (
                    <button
                      className={'theme-preview ' + theme}
                      key={theme}
                      onClick={() =>
                        prefs.set({ terminalTheme: theme, palette: 'default' })
                      }
                    >
                      <code>
                        rovide ~ ❯<br />
                        <span>Connected to your workspace</span>
                        <br />▍
                      </code>
                      <strong>
                        {theme === 'light' ? 'Light Terminal' : 'Dark Terminal'}
                      </strong>
                    </button>
                  ))}
                </div>
                <Row title="内置主题" description="终端和应用共享背景">
                  <Select
                    label="内置主题"
                    value={prefs.palette}
                    onChange={(v) =>
                      prefs.set({ palette: v as typeof prefs.palette })
                    }
                    options={[
                      { value: 'default', label: 'Rovide' },
                      ...Object.entries(bundledThemes).map(([id, t]) => ({
                        value: id,
                        label: t.label,
                      })),
                    ]}
                  />
                </Row>
                <div className="theme-preview-grid">
                  {Object.entries(bundledThemes).map(([id, t]) => (
                    <button
                      key={id}
                      className="theme-preview"
                      style={{ background: t.background, color: t.foreground }}
                      onClick={() =>
                        prefs.set({ palette: id as typeof prefs.palette })
                      }
                    >
                      <code style={{ color: t.foreground }}>
                        rovide ~ ❯<br />
                        <span style={{ color: t.green }}>Connected</span>
                      </code>
                      <strong>{t.label}</strong>
                    </button>
                  ))}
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
                  <dt>Version</dt>
                  <dd>0.1.0</dd>
                  <dt>Configuration</dt>
                  <dd>{inventory?.appConfigPath ?? '~/.rovide'}</dd>
                  <dt>Key Vault</dt>
                  <dd>{inventory?.keyDirectory ?? '~/.rovide/ssh/keys'}</dd>
                </dl>
              </div>
            )}
          </div>
          <footer>
            偏好自动保存在 .rovide；账号需点击保存。规划示例不会生效。
          </footer>
        </main>
      </div>
    </Modal>
  );
}
