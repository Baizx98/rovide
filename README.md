# Rovide

Rovide 是面向 Windows 的终端、SSH 主机管理与 SFTP 客户端。

Tauri 2 · Rust · React · TypeScript · xterm.js

## 当前功能

- SSH Vault 启动后显示主机列表，提供搜索、分组、标签、ProxyJump 和本机 SSH Config 读取。顶部的 SSH Vault 菜单可进入密钥、命令片段与操作日志。
- 顶栏的 `+` 或主菜单的“新建终端”可打开 PowerShell、已安装的 WSL 发行版或 SSH 主机。终端支持多标签、拖放分屏与重新连接。
- SFTP 支持浏览目录、打开和编辑远程文件、上传和下载，并可跟随 SSH 终端目录。
- 底部状态栏提供连接详情、会话切换、终端时长、资源监视、SFTP 传输和错误信息。
- 设置支持终端外观、语言、状态栏、SFTP 和 WebDAV。加密同步包含应用管理的 Host、密钥和身份，详见 [WebDAV 云同步](docs/webdav-sync-design.md)。

## 产品方向

本地和远程 Agent 开发使用 Orca。Rovide 聚焦终端、SFTP、Host 管理与云同步，移动端及跨端同步留待后续开发。原 Agent Workspace 版本保存在本地分支 `codex/backup-workspace`。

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

- 主机配置存于应用独立的 `connections.json`。系统 SSH Config 中的主机由应用只读加载。
- 既有 SSH Vault 标签与终端设置继续使用原来的本地配置。旧 Workspace 保存的终端可从状态栏的会话列表打开，重新连接后恢复交互。
- 退出应用会关闭终端进程。重启后保留标签，连接可手动恢复。
