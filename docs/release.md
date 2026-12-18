# Rovide 桌面发布与升级

3.2.0 是首个包含更新入口的 Windows x64 版本。旧版需要先手动运行 NSIS 安装包。设置页可以关闭启动检查，也可以手动检查。发现更新后由用户确认安装，开始前先保存编辑器内容。普通终端会断开，服务器上的 tmux 会话可以重新连接。

## GitHub Actions 签名与草稿

1. 日常开发推送 dev，稳定后合并到 main。两个分支推送时都运行 Build and test，测试不读取生产密钥。需要安装包时，在 Actions → Signed packages → Run workflow 选择分支并保留 package。构建使用同一应用标识和签名，会共用数据，覆盖安装前请备份。仅 main 可明确选择 draft 来创建草稿。
2. Windows 和 Android 在只读任务中测试并构建。检查本次提交、工作流和构建依赖，确认无误后在 Review deployments 中批准 production。仅可信提交可获批，尤其注意任何读取凭据的脚本变更。
3. 签名步骤从 production 环境获取 TAURI_SIGNING_PRIVATE_KEY、ANDROID_KEYSTORE_BASE64、ANDROID_KEYSTORE_PASSWORD。Android 使用固定别名 rovide，PKCS12 存储与密钥使用同一口令。不要将这些值打印、提交或放入构建产物。
4. Windows 回环测试验证同版本跳过、旧版本下载及篡改拒绝，不运行安装程序。Android 使用 apksigner 检查签名。从 Artifacts 下载 verified-packages，有效期 14 天。package 到此结束，勿安装 unsigned 中间产物。draft 模式还会为当次提交创建未公开草稿，已有同版本时停止。
5. 草稿需单独审核，签名审批不会公开发布。检查签名与校验文件、安装和升级结果。Android 调试版与正式版证书不同，请先备份数据，避免直接卸载导致丢失。

本地开发使用 pnpm test、cargo test --locked --manifest-path src-tauri/Cargo.toml 和 ./scripts/release.ps1 -CheckVersion，不需要生产私钥。备份属于敏感凭据，请限制云端读取权限，不共享和下载。更新签名不提供 Windows Authenticode 身份认证。

## 稳定渠道

1. 统一 package.json、Cargo.toml、Cargo.lock、tauri.conf.json、Android versionName 和 versionCode。使用三段数字版本，后两段各小于 100。Android 编号为 major × 10000 + minor × 100 + patch。添加 docs/releases/vX.Y.Z.md。
2. 确认干净提交的测试通过，正式发布前核对 vX.Y.Z 指向同一提交。标签 CI 仅做验证。预览版使用独立的 prerelease，禁止标记 Latest。
3. 在同一份草稿中核对 Windows 安装包、.exe.sig、Android APK、latest.json、SHA256SUMS.txt。安装包 URL 必须包含固定标签，清单里的签名必须与 .sig 一致。Android 调试包不进入此渠道。
4. 审核后再公开草稿并设为 Latest。核对 [稳定清单](https://github.com/Baizx98/rovide/releases/latest/download/latest.json) 及其附件可下载，在隔离的旧版 Windows 环境完成一次确认、安装、重启和配置保留检查。首次发布前或网络断开时客户端可能无法获取清单。
5. 已发布标签和附件保持不变。回退时从已知可用代码发布更高补丁版本。轮换密钥需提前用旧密钥发布内置新公钥的过渡版本。丢失旧私钥后旧客户端需要手动安装受信任的新版本。

参考 [Tauri Updater](https://v2.tauri.app/plugin/updater/)。
