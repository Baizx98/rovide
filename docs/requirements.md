# Rovide — 需求基线 v0.1

来源：项目发起人于 2026-10-22 提供的需求分析。本文件保留实施范围与验收边界。

## 定位

Tauri 2 轻量级、Remote-first、Agent-native IDE，逐步替代 VS Code Remote SSH、Codex 插件和独立 SSH/SFTP 客户端。第一版仅支持 Windows 本机连接远程 Linux，充分利用已有 Tailscale 网络。

模块围绕统一 Workspace：`SSH Host + Remote Directory + Open Files + Terminals + Agent Sessions`。切换时同步上下文。Agent 采用独立 Adapter，优先使用 Provider 原生结构化协议，首个 Provider 为 Codex App Server。

## 技术路线

React + TypeScript + Vite → Tauri IPC → Rust → SSH → Linux。UI 使用 Tailwind CSS + shadcn/ui；后续终端 xterm.js、编辑器 Monaco；SSH/SFTP 优先评估 ssh2。本地配置持久化，必要时再引入 SQLite。监控优先通过 SSH 采集结构化数据，不依赖远程常驻服务。

## 分阶段实施

| 阶段     | 最小能力                                                                                  | 验收                                     |
| -------- | ----------------------------------------------------------------------------------------- | ---------------------------------------- |
| Phase 0  | Tauri 工程、IDE 布局、路由、状态和配置存储                                                | Windows 桌面运行，主界面及面板可用       |
| Phase 1  | 主机保存、真实 SSH 认证/连接/断开、xterm.js PTY、输入输出/resize、错误状态                | 学校服务器正常使用 bash、vim、htop、tmux |
| Phase 2  | SFTP 文件树、读取/操作、上传下载、属性/导航、主机联动                                     | 日常远程文件管理无需其他客户端           |
| Phase 3  | Monaco、多标签、远程保存、语法高亮、查找替换、未保存状态、外部修改检测、Diff              | 可编辑、保存和查看远程代码               |
| Phase 4A | Agent Core/Adapter、Codex App Server、会话创建/列表/历史、聊天/流式消息                   | 原生聊天和历史可用                       |
| Phase 4B | 工具可视化、命令/文件审批、恢复/中断、编辑器上下文联动                                    | 真实 Codex 开发任务不依赖 VS Code 插件   |
| Phase 5  | CPU/内存/进程、GPU/显存/进程、磁盘容量/I/O、网络速率/连接、在线用户/会话                  | 无需手动监控命令即可查看真实状态         |
| Phase 6  | 第二 Provider、终端/Agent 恢复、Git/LSP/搜索、端口转发/高级传输、跨设备/通知、性能/安装包 | 逐项拆分，不一次全部实施                 |

## 约束

1. 一次只实施一个 Phase，先明确最小集合再编码。
2. 必须编译、测试、运行验证，不用 Mock 冒充真实功能。
3. 每阶段提供实现摘要、测试结果、已知问题及独立 Git Commit。
4. 上一阶段未经确认，不自动进入下一阶段。
5. 只预留必要接口，不提前建设复杂基础设施。

不实现科研知识库、文献管理、多 Agent 编排、腾讯云 Gateway、独立 Web 服务、Android、复杂远程 Daemon、插件市场或 VS Code 插件兼容。
