# Rovide

Remote-first, Agent-native IDE for Windows and remote Linux hosts.

Tauri 2 · Rust · React · TypeScript · xterm.js

## 当前实现

- 顶部两个固定页面：Agent 工作台 / SSH Vault，支持 Ctrl+1 / Ctrl+2 切换并保留上下文。
- 工作台左上为项目 → 会话树，左中技能/指令/MCP 配置、左下环境；中央为唯一当前会话，文件树与终端沿用既有实现。
- 项目选择、历史选择、展开状态、新会话草稿按项目持久化；新建会话与输入草稿不会提前创建历史或中央聊天标签。
- 面板标签可拖到任意边缘拆分或合并为标签组，可多层分屏、调整尺寸、按项目保存布局。
- SSH Vault 独立管理 Hosts、Keychain / Identities、Snippets、Logs；主机支持标签、List/Grid 和 ProxyJump。
- Vault 默认图标导航；终端入口独立，标签右键操作、+ 常用连接选择、拖放分屏，底部会话切换与上下文详情。Bash / Zsh 目录元数据驱动 SFTP 跟随，右侧命令工具按需打开。
- 终端默认与浅色应用配色统一，支持深色或跟随主题；Vault 以圆角卡片呈现，标签行集中展示连接信息。见 [终端外观说明](docs/terminal-appearance.md)。
- 融合式窗口顶栏、Logo 主菜单、设置和底部状态栏；侧栏与面板可调，工作台终端支持聊天宽度/全宽切换。
- Vault 支持左右、上下、三列、四宫格终端；右侧真实 SFTP 支持目录导航、预览、上传下载，并可独立切换主机。
- SSH / WSL / 本地项目可切换；支持真实 PowerShell、WSL 终端和项目文件树。
- 已连接 SSH 主机显示真实 CPU / 内存采样，支持连接和断开。
- SSH 主机卡片、搜索、分组、配置详情；读取本机 SSH Config 及 Include。
- 应用独立 `connections.json`，支持主机新增、修改和删除，不修改系统 SSH Config。
- 系统 OpenSSH + Rust 管理的 ConPTY + xterm.js：真实交互、密钥/密码认证、resize、断开及重新连接。
- Ed25519 密钥创建、公钥列表/指纹/复制、公钥上传。保护口令在 PTY 中输入，不写入配置。
- 通过 SSH 读取项目目录与 UTF-8 文件，只读预览限制为 512 KiB；禁止越出项目根目录。

**Agent Provider 尚未接入。** 对话记录目前是本机草稿；额度和 Agent 任务耗时暂无真实来源。技能和 MCP 保存配置引用，尚不执行或建立连接。指令可插入草稿。完整 SFTP、编辑器和监控仍属于后续阶段。

本轮交互与限制见 [Vault 导航说明](docs/vault-navigation.md)。

## 启动

需要 Node.js 22.12+、pnpm 11、Rust stable（MSVC）、Visual Studio C++ 桌面开发组件、Windows SDK 和 WebView2。安装 Rust 后须重开终端以刷新 PATH。

```powershell
pnpm install
pnpm tauri dev
```

独立桌面可执行文件（不生成安装包）：

```powershell
pnpm desktop:build
```

输出：`src-tauri/target/debug/rovide.exe`，内嵌前端资源，可以直接运行，无需 Vite 服务。正式优化构建使用 `pnpm tauri build --features custom-protocol --no-bundle`。先执行测试，再生成交付构建：Cargo 集成测试可能重建同目录下的开发版二进制。

`pnpm dev` 仅用于浏览器 UI 预览，不会提供本机 SSH、密钥或远程文件能力。

## 验证

```powershell
pnpm build
pnpm test
cargo test --manifest-path src-tauri/Cargo.toml
```

在用户明确授权的服务器上运行 SSH 验收（不会修改远端授权文件）：

```powershell
$env:ROVIDE_TEST_SSH_HOST = 'your-ssh-config-alias'
cargo test --manifest-path src-tauri/Cargo.toml --test ssh_acceptance -- --include-ignored --test-threads=1
```

测试包括真实 SSH 和 PowerShell PTY、中文、远程目录、终端 resize、退出码、密钥生成、项目读取、路径边界和 SSH 资源指标。密钥生成测试只使用临时目录。

## 配置与运行时

- 主机：应用配置目录下的 `connections.json`（版本 1）。Windows 通常为 `%APPDATA%/dev.rovide.desktop/connections.json`；主机详情可查看实际路径。
- 新密钥：同目录下 `ssh/keys/`，与主机 JSON 分开，后续 WebDAV 同步不应包含私钥。
- 系统主机：`~/.ssh/config`，只读枚举具体别名；连接时由 OpenSSH 解析完整规则，包括代理、跳板、known_hosts 和密钥代理。
- 项目、布局、草稿：桌面 WebView 的本地存储，浏览器预览有独立存储。旧的验收 A/B 示例记录会迁移清理，用户项目保留。
- 终端进程由 Rust 后端持有，标签移动或项目切换不会重建进程；退出应用会关闭连接。重启后标签保留，连接需主动重连。

项目预览要求远端有 Python 3，并支持无交互 SSH 密钥认证。它不是 SFTP 编辑器，不提供写入。

最新实施范围、验证结果与限制见 [Vault 与窗口布局](docs/vault-and-window-layout.md)。之前记录见 [项目导航阶段 1](docs/project-navigation-stage-1.md)、[工作台重设计](docs/workbench-redesign.md) 和 [Phase 1 记录](docs/phase-1.md)。
