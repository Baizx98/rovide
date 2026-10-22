# Rovide

Your Remote, Agent-Native IDE.

基于 **Tauri 2 + Rust + React + TypeScript + Vite**，面向 Windows 本机与远程 Linux 服务器的轻量 IDE。UI 使用 Tailwind CSS 4 与 shadcn/ui 基础组件（Radix UI + CVA）。

## 当前进度：Phase 0 界面 Demo

- IDE 主布局：活动栏、工作区侧栏、中央内容、Agent 区域、底部终端区域与状态栏。
- 工作台、SSH 主机、远程文件、监控、设置的 hash 路由。
- 创建、切换、筛选、移除工作区；校验主机、用户名、SSH 端口与 Linux 绝对路径。
- Zustand 统一管理工作区与布局，通过版本化 localStorage 恢复配置。
- Tauri Rust 启动入口、最小权限和 `app_info` IPC；设置页区分桌面与浏览器环境。

**当前不包含真实 SSH、SFTP、PTY、Monaco 或 Agent 接入。** 所有后续模块显示明确的空状态，不伪造远程数据。Phase 0 的 Windows 原生验收尚未完成，原因及验证记录见 [阶段记录](docs/phase-0.md)。

## 运行界面 Demo

需要 Node.js 22.12+（或 24 LTS）与 pnpm 11。

```powershell
pnpm install
pnpm dev
```

打开 <http://127.0.0.1:1420>。此模式复用完整 React 界面，但不提供 Tauri IPC；工作区数据仅属于当前浏览器源。桌面应用使用独立的 WebView 本地存储。

## 运行 Windows 桌面应用

先安装 [Tauri 官方 Windows 前置依赖](https://v2.tauri.app/start/prerequisites/#windows)：

1. Microsoft C++ Build Tools，选择 **Desktop development with C++**，包含 MSVC 与 Windows SDK。
2. Rust 稳定版，使用 `x86_64-pc-windows-msvc` 工具链。
3. Microsoft Edge WebView2 Runtime。

安装后重新打开终端，检查 `rustc --version` 与 `cargo --version`，然后运行：

```powershell
pnpm install
pnpm tauri info
pnpm tauri dev
```

编译桌面可执行文件：

```powershell
pnpm tauri build --no-bundle
```

成功后文件位于 `src-tauri/target/release/rovide.exe`。当前关闭安装包生成，Windows 安装包留在 Phase 6。

## 验证

```powershell
pnpm build
pnpm test
```

`pnpm build` 包含 TypeScript 检查与 Vite 生产构建。Vitest 覆盖配置校验、工作区隔离、活动工作区删除回退、持久化恢复与无效缓存过滤。浏览器人工验收流程见 [阶段记录](docs/phase-0.md)。

## 目录

```text
src/
  App.tsx                 IDE 布局、路由与页面
  components/ui/          shadcn/ui 基础组件
  lib/workspace.ts        工作区模型与校验
  lib/store.ts            状态管理及本地持久化
  lib/backend.ts          Tauri IPC 边界与浏览器环境识别
  styles.css              主题与布局
src-tauri/
  src/lib.rs              Rust 应用和 IPC 命令
  capabilities/           Tauri 最小权限
  tauri.conf.json         桌面窗口、CSP 与构建配置
docs/
  requirements.md         产品范围和分阶段计划
  phase-0.md              最小范围、测试结果和已知问题
```

统一上下文为 `SSH Host + Remote Directory + Open Files + Terminals + Agent Sessions`。当前后三项保留为空数组，不提前实现连接池、运行时或 Provider 基础设施。

快捷键：`Ctrl K` 创建工作区；`` Ctrl ` `` 切换终端。面板也可通过顶栏按钮及设置页切换。

一次只实施一个 Phase；上一阶段确认后才进入下一阶段。
