# 参与 Rovide

请先查看 [Issues](https://github.com/Baizx98/rovide/issues)。报告界面问题时注明平台、系统版本、屏幕尺寸、复现步骤、预期和实际结果。请用示例主机复现，敏感内容见 [SECURITY.md](SECURITY.md)。

## 环境

使用 Node.js 24 和 `package.json` 指定的 pnpm 版本。在仓库根目录运行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm test
```

### Windows

准备 Rust stable MSVC、Visual Studio C++ 桌面开发组件、Windows SDK 和 WebView2。SSH 功能使用 Windows OpenSSH 客户端，同步需要系统 curl。WSL 和 Agent CLI 为可选依赖。

```powershell
pnpm tauri dev
```

仅运行 `pnpm dev` 只提供浏览器界面预览。要验证真实 PTY、文件选择器、密钥库或 SSH，请使用桌面进程。

```powershell
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo test --manifest-path src-tauri/Cargo.toml
pnpm desktop:build
```

最后一条命令将前端打包进 `src-tauri/target/debug/rovide.exe`。集成测试可能会重建开发用二进制，建议先测试再打包。优化构建请运行 `pnpm tauri build --features custom-protocol --no-bundle`，生成 `src-tauri/target/release/rovide.exe`。

默认测试使用临时目录、本机 PowerShell 和回环 WebDAV 服务。带有 `#[ignore]` 的远端测试需要专门授权的测试主机。请先阅读对应测试，尤其是会创建和移动文件的 SFTP 测试。

### Android

需要 JDK 17、Android SDK Platform 35、Build Tools 35.0.0 和 Platform Tools。设置 `JAVA_HOME` 和 `ANDROID_HOME`，Gradle 使用仓库内的 wrapper。先构建 WebView 资源，Gradle 的 clean 任务会清除这些文件。

```powershell
pnpm android:web
.\android\gradlew.bat -p android testDebugUnitTest lintDebug assembleDebug
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

Linux 和 macOS 下第二步使用 `bash android/gradlew -p android testDebugUnitTest lintDebug assembleDebug`。Windows 只需要打包时可运行 `pnpm android:build`。最低 Android 8.0，需要支持现代 JavaScript 的 Android System WebView。测试 APK 使用本地调试签名，换一台机器或另一次 CI 构建的签名可能不同。卸载会删除本地资料，请先备份。生产分发需使用独立且稳定的签名密钥。

## 代码结构

| 路径 | 主要职责 |
| --- | --- |
| `src/components/Vault.tsx` | Windows 主机、标签、分屏和后台会话 |
| `src/lib/terminal-runtime.ts` | 终端实例、焦点与 PTY 生命周期 |
| `src-tauri/src/` | Rust 命令、OpenSSH、ConPTY、SFTP、DPAPI |
| `mobile/` | Android 主机页面、xterm.js、触屏交互和原生消息桥 |
| `android/app/src/main/java/dev/rovide/mobile/` | JSch、文件选择器、Android Keystore 与坚果云传输 |
| `fixtures/` | 两端生成的 v1 加密样本，使用虚构主机和公开测试口令 |

## 提交前

1. 为行为变更添加测试。修改同步格式时请让两端都能读取旧样本，避免覆盖已有样本掩盖兼容性问题。
2. 修改终端后请验证输入、中文和窗口缩放，开两个终端，关闭其中一个，确认另一个仍然可用。测试命名会话时记录远程 Shell 的 `echo $$`，从另一端接回后再次检查。
3. 仅格式化改动的文件。TypeScript 使用 Prettier，Rust 使用 rustfmt。
4. 每个提交聚焦一个目的，标题采用 `feat: …`、`fix: …`、`test: …` 或 `doc: …`。PR 请说明用户可见的变化、验证平台和未测项，有界面改动时附脱敏截图。
