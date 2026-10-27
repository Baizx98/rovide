# Rovide

Remote-first, Agent-native IDE for Windows and remote Linux hosts.

Tauri 2 · Rust · React · TypeScript · xterm.js

## 当前实现

- 顶部统一标签，支持左右/上下分屏、拖动标签到另一分屏、调整分屏尺寸。
- 侧栏直接展示项目历史；项目下有对话草稿历史、文件预览、独立终端。
- SSH 主机卡片、搜索、分组、配置详情；读取本机 SSH Config 及 Include。
- 应用独立 `connections.json`，支持主机新增、修改和删除，不修改系统 SSH Config。
- 系统 OpenSSH + Rust 管理的 ConPTY + xterm.js：真实交互、密钥/密码认证、resize、断开及重新连接。
- Ed25519 密钥创建、公钥列表/指纹/复制、公钥上传。保护口令在 PTY 中输入，不写入配置。
- 通过 SSH 读取项目目录与 UTF-8 文件，只读预览限制为 512 KiB；禁止越出项目根目录。

**Agent Provider 尚未接入。** 对话记录目前是本机草稿，关闭标签后仍可从项目历史恢复，不伪造 Agent 回复。完整 SFTP、编辑器和监控仍属于后续阶段。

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

测试包括真实 PTY、中文、远程目录、终端 resize、退出码、密钥生成、项目读取和路径边界。密钥生成测试只使用临时目录。

## 配置与运行时

- 主机：应用配置目录下的 `connections.json`（版本 1）。Windows 通常为 `%APPDATA%/dev.rovide.desktop/connections.json`；主机详情可查看实际路径。
- 新密钥：同目录下 `ssh/keys/`，与主机 JSON 分开，后续 WebDAV 同步不应包含私钥。
- 系统主机：`~/.ssh/config`，只读枚举具体别名；连接时由 OpenSSH 解析完整规则，包括代理、跳板、known_hosts 和密钥代理。
- 项目、布局、草稿：桌面 WebView 的本地存储，浏览器预览有独立存储。旧的验收 A/B 示例记录会迁移清理，用户项目保留。
- 终端进程由 Rust 后端持有，标签移动或项目切换不会重建进程；退出应用会关闭连接。重启后标签保留，连接需主动重连。

项目预览要求远端有 Python 3，并支持无交互 SSH 密钥认证。它不是 SFTP 编辑器，不提供写入。

实施范围、验证结果与限制见 [Phase 1 记录](docs/phase-1.md)。
