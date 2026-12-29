<div align="center">

<img src="public/rovide.svg" width="64" alt="Rovide">

# Rovide

**3.3 极简界面测试中** · [当前功能范围](docs/releases/v3.3.0.md) · 下方旧版截图及高级功能说明仅适用于 3.2 和更早版本。

**在电脑上启动远程任务，在手机上接着用。**

[![CI](https://github.com/Baizx98/rovide/actions/workflows/ci.yml/badge.svg)](https://github.com/Baizx98/rovide/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-MIT-087664)](LICENSE)
![Platforms](https://img.shields.io/badge/Windows%20%2B%20Android-SSH-152831)

[快速开始](#快速开始) · [坚果云同步](#坚果云同步) · [构建与贡献](CONTRIBUTING.md) · [安全说明](SECURITY.md) · [English](docs/README.en.md)

</div>

Rovide 是一个开源 SSH 客户端。同一主机可保存多条线路，支持可选 SFTP、普通 SSH 和 tmux 持久会话。两端可以独立使用，跨设备同步可选，无需注册 Rovide 账号。

![Windows 工作台测试数据示例](docs/images/workbench31.png)

[手机全键盘示例](docs/images/keys23.png) · [工作台使用说明与验收范围](docs/workbench-3.1.md)

## 快速开始

当前源码为 **3.3.0**。Windows x64 安装包支持启动检查和确认后升级，详见[版本发布与更新验证](docs/release.md)。可从 [Signed packages](https://github.com/Baizx98/rovide/actions/workflows/release.yml) 成功运行的 verified-packages 下载签名安装包，或[自行构建](CONTRIBUTING.md)。测试包用于试用，请保留主机和密钥的独立备份。

1. 在主机面板新增主机，按地址核对 SSH 指纹。Windows 可用 Ctrl P 搜索主机，按 Enter 打开终端。
2. 点击主机打开终端。用 Ctrl Shift T 创建持久终端，目标主机需已安装 tmux。
3. 在另一台设备配置同一服务器账号，刷新「持久会话」，点名称接回。默认同时访问，独占接入会分离其他客户端。
4. 关闭持久终端标签只分离连接。要停止运行，打开会话菜单选择「结束会话」。

## 平台能力

| 功能 | Windows | Android |
| --- | --- | --- |
| SSH 与主机管理 | 多线路、跳板、私钥和只读 SSH Config | 多线路、跳板和私钥 |
| 终端复用 | 多标签、快捷键 | 滑动切换、全键盘 |
| 后台任务 | tmux 共享与独占接入 | tmux 共享与独占接入 |
| SFTP | 浏览、上传、下载、远程文本编辑 | 浏览、上传和下载 |
| 本地终端 | PowerShell、WSL、Agent CLI 快捷启动 | 仅远程 SSH |
| 加密同步 | 坚果云和兼容的 WebDAV 服务 | 坚果云 |

Windows 本地终端默认从用户主目录启动。可在设置页修改。按 Ctrl Shift T 新建持久终端，Ctrl Shift R 调出历史提示，Tab 填入命令。手动历史同步请阅读[记录范围和清除方式](docs/workbench-3.1.md)。

## 坚果云同步

**手动同步会包含保存的密码和托管私钥。** 首次使用建议先用一条测试主机验证下载，再加入常用凭据。

1. 按[坚果云官方说明](https://help.jianguoyun.com/?p=2064)生成第三方应用密码。建议每台设备单独生成。
2. 在 Windows 打开「设置 → 资料同步」，输入账号与应用密码，验证并保存。启用同步，为资料库设置独立的加密口令，至少 12 个字符。预览本地和云端差异后再确认。
3. 在 Android 打开「设置 → 资料同步」，输入同一账号、该设备的应用密码和相同的加密口令。预览后逐条解决冲突，再确认同步。
4. 在任一设备修改资料后，先在该设备同步，再到另一端同步。手机上的删除也可能传播到电脑，请检查预览中的删除项目。

云端文件为 `https://dav.jianguoyun.com/dav/rovide/vault.enc`。主机、身份和托管凭据使用 AES-256-GCM 加密。加密口令不随资料库上传，遗失后无法代为恢复。终端滚动记录、运行中的进程、主机信任记录、片段和界面偏好都留在各自设备上。

如果服务端忽略条件写入或无法提供可用的 ETag，客户端会停止覆盖云端快照。协议已用本地 WebDAV 服务和双向加密样本测试，真实坚果云账号仍需实测。详见[协议与恢复](docs/webdav-sync-design.md)。

## 开发与反馈

- [构建、测试与提交变更](CONTRIBUTING.md)
- [报告问题](https://github.com/Baizx98/rovide/issues) · [安全问题处理](SECURITY.md)
- Windows 使用 Tauri、Rust、React 和 xterm.js，Android 使用 Java、JSch、OkHttp 和本地打包的 React / xterm.js。
- 源代码按 [MIT 许可证](LICENSE) 发布。第三方组件保留各自的许可证，见 [licenses](licenses/)。
