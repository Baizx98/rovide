# Rovide 桌面发布与升级

3.2.0 是首个包含更新入口的 Windows x64 版本。旧版需要先手动运行 NSIS 安装包。设置页可以关闭启动检查，也可以手动检查。发现更新后由用户确认安装，开始前先保存编辑器内容。普通终端会断开，服务器上的 tmux 会话可以重新连接。

## 本地生成和验证

在 Windows x64 仓库根目录准备 Rust、Node、pnpm、WebView2 和 Tauri Windows 构建环境。使用与配置中公钥配对的签名文件。默认位置是 `%LOCALAPPDATA%\RovideBuild\release-keys\rovide-v1.key`，旁边放同名追加 .pub 的公钥。妥善保管私钥，另做加密离线备份。私钥不进入仓库、日志或安装包。更新签名不提供 Windows Authenticode 身份认证。

```powershell
pnpm install --frozen-lockfile
./scripts/release.ps1 -CheckVersion
pnpm test
cargo test --locked --manifest-path src-tauri/Cargo.toml
./scripts/release.ps1
```

默认从源码构建，不写入 Git 或 GitHub。只有在本机已用完全相同的代码编译 release 和 custom-protocol 时才使用 -UseExistingBuild。脚本检查版本、生成 NSIS 包和签名、写出清单与 SHA-256，然后让真实更新插件在回环地址读取清单。分别以同版本和模拟的 3.1.0 版本检查更新，下载并验证安装包，再确认改动过的副本被拒绝。测试不会运行安装程序。任意步骤失败都应停止发布。

## 稳定渠道

1. 统一 package.json、Cargo.toml、Cargo.lock、tauri.conf.json、Android versionName 和 versionCode。使用三段数字版本，后两段各小于 100。Android 编号为 major × 10000 + minor × 100 + patch。添加 docs/releases/vX.Y.Z.md。
2. 确认干净提交的测试通过，在获准发布后为该提交创建 vX.Y.Z 标签。标签 CI 仅做验证。预览版使用独立的 prerelease，禁止标记 Latest。
3. 从对应标签重新构建。只把 artifacts/release/vX.Y.Z 内的四个文件作为同一份 GitHub Release 草稿的附件。逐项核对安装包、.exe.sig、latest.json、SHA256SUMS.txt。安装包 URL 必须包含固定标签，清单里的签名必须与 .sig 一致。Android 调试包不进入此渠道。
4. 审核后再公开草稿并设为 Latest。核对 [稳定清单](https://github.com/Baizx98/rovide/releases/latest/download/latest.json) 及其附件可下载，在隔离的旧版 Windows 环境完成一次确认、安装、重启和配置保留检查。首次发布前或网络断开时客户端可能无法获取清单。
5. 已发布标签和附件保持不变。回退时从已知可用代码发布更高补丁版本。轮换密钥需提前用旧密钥发布内置新公钥的过渡版本。丢失旧私钥后旧客户端需要手动安装受信任的新版本。

参考 [Tauri Updater](https://v2.tauri.app/plugin/updater/)。
