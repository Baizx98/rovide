<div align="center">

<img src="public/rovide.svg" width="64" alt="Rovide">

# Rovide

**在电脑上启动远程任务，在手机上接着用。**

[![CI](https://github.com/Baizx98/rovide/actions/workflows/ci.yml/badge.svg)](https://github.com/Baizx98/rovide/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-MIT-087664)](LICENSE)
![Platforms](https://img.shields.io/badge/Windows%20%2B%20Android-SSH-152831)

[快速开始](#快速开始) · [坚果云同步](#坚果云同步) · [构建与贡献](CONTRIBUTING.md) · [安全说明](SECURITY.md) · [English](docs/README.en.md)

</div>

Rovide 是一个开源 SSH 客户端。用分组整理主机，用 SFTP 传文件，用命名 tmux 会话让远程任务在断开连接后继续运行。两端可以独立使用，跨设备同步可选，无需注册 Rovide 账号。

![Windows 工作台，使用示例主机展示快速连接和本地启动项](docs/images/windows-workspace.png)

<p align="center">
  <img width="30%" src="docs/images/android-hosts.png" alt="Android 主机分组">
  <img width="30%" src="docs/images/android-terminal.png" alt="Android 在两条 SSH 会话之间切换">
  <img width="30%" src="docs/images/android-sync.png" alt="在 Android 配置坚果云加密同步">
</p>

## 快速开始

当前为 **0.1.0 开发预览**。可以从 [GitHub Actions](https://github.com/Baizx98/rovide/actions/workflows/ci.yml) 成功运行的构建中下载测试包，或[自行构建](CONTRIBUTING.md)。测试包用于试用，请保留主机和密钥的独立备份。

1. **连接主机**。在工作台输入 `dev@lab.example.org:2222` 这样的地址，回车即可预填新主机。已有的主机可按名称、分组或标签搜索。密码可以留空，私钥可以从「密钥」导入。首次连接请通过可信渠道核对服务器指纹。
2. **在 Windows 启动持久会话**。点主机右侧的 `tmux`，将会话命名为 `work`。在打开的终端里运行构建、训练或 Agent CLI。远端需要安装 [tmux](https://github.com/tmux/tmux)。
3. **从 Android 接回**。同步或手动添加同一台主机。点主机行右侧的「⋯ → 持久会话」，填入 `work`，使用同一个远端账号连接。可以在电脑上先按 `Ctrl+B` 再按 `D` 分离。
4. **结束任务**。在远端 Shell 使用 `exit` 关闭当前窗格。最后一个窗格退出后，tmux 会话也会结束。再次输入相同名字会新建会话。

普通 SSH 不需要 tmux。Windows 关闭标签时选择「放到后台」，可从工作台的「继续会话」找回本机正在运行的终端。退出程序会关闭本机进程和 SSH 连接。

**Android 单手切换**。点终端底部左侧的叠层数字按钮选择会话，或在该按钮、顶部标题栏上左右滑动。用左上角返回键可回到工作台，已打开的终端会留在「继续会话」中。

Android 在连接期间启动前台服务，让你可以切换应用或选择 SFTP 文件。允许通知后，轻点会话通知即可返回终端。最后一条连接断开或从最近任务划掉应用时，服务停止。网络中断或系统回收进程仍会断开普通 SSH。需要跨设备或重启应用后继续的任务请使用命名会话，服务器重启后需自行重新启动任务。

## 平台能力

| 功能 | Windows | Android |
| --- | --- | --- |
| SSH 与主机管理 | 主机、分组、标签、身份、只读 SSH Config | 增删改、分组、搜索、读取同步身份 |
| 密钥 | 导入、生成、托管 | 从文件导入、选择、同步、移除 |
| 终端复用 | 多标签、拖动分屏、后台运行 | 多会话切换、触屏快捷键、前台服务 |
| 持久任务 | 创建或接回命名 tmux 会话 | 创建或接回命名 tmux 会话 |
| SFTP | 浏览、上传、下载、远程编辑 | 浏览、通过系统文件选择器上传和下载 |
| 本地终端 | PowerShell、WSL、Agent CLI 快捷启动 | 仅远程 SSH |
| 跳板与代理 | 支持主机链与代理 | 仅直连，遇到代理配置会停止 |
| 加密同步 | 坚果云和兼容的 WebDAV 服务 | 坚果云 |
| 命令片段 | 本机保存 | 本机保存，插入后手动执行 |

Windows 新建本地终端或 Agent 会话默认从用户主目录启动。在「设置 → 通用 → 默认工作目录」选择已有目录，或点「重置」恢复默认值。工作台「快速启动」右侧的目录可临时切换路径。选 PowerShell、WSL 或已安装的 Codex、Claude Code、Gemini CLI 即可启动。WSL 请填写 Linux 绝对路径。

按 `Ctrl+,` 打开[设置](docs/images/windows-settings.png)，在「主题与外观」悬停预览配色、点击应用。点击底部「会话」查看[连接与资源](docs/images/windows-sessions.png)，单击会话看详情，双击切回终端。右下角的滑杆按钮可自定义状态栏。

| Windows 快捷键 | 操作 |
| --- | --- |
| `Ctrl+K` | 在工作台和资料库快速查找，终端内保留 Shell 快捷键 |
| `Ctrl+Shift+P` | 在终端内查找会话、主机或启动项，方向键选择，Enter 打开 |
| `Ctrl+Shift+T` | 打开工作台，清空搜索后 Esc 返回原终端 |
| `Ctrl+PageUp` / `Ctrl+PageDown` | 切换标签 |
| `Ctrl+Shift+D` / `Ctrl+Shift+E` | 左右或上下分屏 |
| `Ctrl+Shift+N` | 聚焦下一个窗格 |
| `Ctrl+Shift+W` | 关闭当前窗格 |

## 坚果云同步

**手动同步会包含保存的密码和托管私钥。** 首次使用建议先用一条测试主机验证下载，再加入常用凭据。

1. 按[坚果云官方说明](https://help.jianguoyun.com/?p=2064)生成第三方应用密码。建议每台设备单独生成。
2. 在 Windows 侧栏点「同步」，输入账号与应用密码，验证并保存。启用同步，为资料库设置独立的加密口令，至少 12 个字符。预览本地和云端差异后再确认。
3. 在 Android 点「坚果云」，输入同一账号、该设备的应用密码和相同的加密口令。预览后逐条解决冲突，再确认同步。
4. 在任一设备修改资料后，先在该设备同步，再到另一端同步。手机上的删除也可能传播到电脑，请检查预览中的删除项目。

云端文件为 `https://dav.jianguoyun.com/dav/rovide/vault.enc`。主机、身份和托管凭据使用 AES-256-GCM 加密。加密口令不随资料库上传，遗失后无法代为恢复。终端滚动记录、运行中的进程、主机信任记录、片段和界面偏好都留在各自设备上。

如果服务端忽略条件写入或无法提供可用的 ETag，客户端会停止覆盖云端快照。协议已用本地 WebDAV 服务和双向加密样本测试，真实坚果云账号仍需实测。详见[协议与恢复](docs/webdav-sync-design.md)。

## 开发与反馈

- [构建、测试与提交变更](CONTRIBUTING.md)
- [报告问题](https://github.com/Baizx98/rovide/issues) · [安全问题处理](SECURITY.md)
- Windows 使用 Tauri、Rust、React 和 xterm.js，Android 使用 Java、JSch、OkHttp 和本地打包的 React / xterm.js。
- 源代码按 [MIT 许可证](LICENSE) 发布。第三方组件保留各自的许可证，见 [licenses](licenses/)。
