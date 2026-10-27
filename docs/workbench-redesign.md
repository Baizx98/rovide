# 双页面工作台重设计

需求：固定 Agent 工作台 + 独立 SSH Vault。参考 VS Code Agents Window、Termius Vault、Orca Split Anything。

## 本次最小集合

- 顶部双页面切换，保留各自上下文，Ctrl+1 / Ctrl+2 快捷键。
- 工作台：左上会话、左中工具配置、左下 SSH/WSL/本地环境；中间 Agent 对话、右侧文件树、可展开底部终端。
- 通用分屏：拖拽面板标签到目标边缘或标签组、可调整分隔线、布局持久化与恢复默认。
- SSH Vault：独立 Hosts / Keychain 导航和活动连接，继续使用真实主机配置与终端。
- 已连接 SSH 的真实 CPU/内存采集；本地/WSL 项目与终端采用真实系统能力。
- Skills、指令、MCP 以本机配置面板实现，不宣称未接入的 Agent 或 MCP 运行时可用。
- Agent 仍保持当前 Provider 边界：保存真实草稿，不伪造对话回复。

## 参考

- https://code.visualstudio.com/docs/agents/run/agents-window
- https://www.termius.com/vault
- https://www.onorca.dev/

## 实现

- 固定页面采用顶部居中分段切换；工作台和 Vault 各自保留导航和终端。
- 通用布局树支持多层横向/纵向拆分、标签合并、分隔线拖动/键盘调整，项目布局本机持久化。
- SSH 主机与密钥继续复用真实 OpenSSH 实现，不增加另一套主机配置入口。
- SSH 资源每 8 秒采样，仅采集已连接主机；切到 Vault 后暂停工作台采样。无常驻远端服务。
- 本地文件用 Rust 读取；SSH/WSL 文件预览通过 Python 3，均限制项目边界及文件大小。
- WSL 枚举实际注册发行版，未安装时显示空状态。

## 验证

- 前端生产构建、格式检查通过。
- 前端 29 项测试通过，涵盖布局移动、拆分、折叠、持久化校验、独立项目与本地/WSL 配置。
- Rust 核心 5 项测试通过。
- Windows 原生集成验收 4 项通过：临时密钥生成、本地 PowerShell PTY、`a6000_tail` SSH PTY、远程文件与真实 CPU/内存采样。没有修改远端 authorized_keys。
- Windows 桌面构建成功，原生窗口确认加载 `http://tauri.localhost/` 及本机 SSH Config。
- 浏览器验证底部终端开关、面板拖拽合并/重新拆分、Hosts/Keychain 切换与双固定页面切换。

## 限制

- 系统当前锁屏，原生窗口无法激活，因此本次未完成原生鼠标交互验收；已完成原生编译、配置加载和真实 PTY 后端测试。
- 本机未注册 WSL 发行版，WSL 运行路径待有真实发行版后验收。
- Agent 仅本机草稿；Skills/MCP 仅配置引用；文件预览只读；没有实施完整 Agent、SFTP 或编辑器阶段。
- 分屏保存布局与标签，不会在重启后自动连接 SSH。隐藏终端面板保留运行会话，环境区和终端工具栏可主动断开。
