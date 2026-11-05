# SSH Vault — Phase 2 远程编辑器

Phase 1 已在提交 `c87e33c` 完成，并通过 Windows 构建与 `a6000_tail` 真实 SFTP 验证，本阶段才开始 Monaco 集成。范围仅为 SSH Vault；未修改 Agent Workspace、SSH 认证、PTY 或终端渲染逻辑。

## 结构与界面

- `remote_files.rs`：通过现有 SFTP v3 Client 提供文档快照、版本检查、安全保存、图片读取和 VS Code CLI 跳转。
- `remote-documents.ts`：Host ID + 原始远程绝对路径作为唯一标识；读写状态与布局无关，编辑时只更新内存，不发网络请求。
- `monaco-models.ts`：每个文档唯一 Monaco Model，保留撤销历史；按编辑器组/文件保留视图状态。切换文件、终端、主机或编辑器位置不重新读取 Model。
- `RemoteEditorPane.tsx`：文件内部标签、保存、另存为、Diff、关闭确认及 ResizeObserver。复用 Vault 顶部标签管理器加入独立 `Editor` 标签，编辑器自身文件标签仅切换文档，不混入终端实例。
- 默认双击文本文件在当前终端右侧打开，宽度可拖动；右键可选右侧、独立标签或 VS Code。编辑器右上按钮在独立标签与终端右侧之间移动整个编辑组，不销毁文档。
- 保存/另存为、路径复制、SFTP 定位、在文件目录新建终端、VS Code 均由编辑器单行图标工具栏提供。
- 关闭终端最后一个窗格时，该终端旁的编辑器转为独立标签，避免未保存文档变成不可访问状态。关闭编辑器不会关闭终端或 SSH Session。
- 关闭未保存文件、编辑组、应用时支持保存/放弃/取消；保存失败或冲突不会继续关闭。若保存期间又产生新编辑，不将其标为已保存或丢弃。
- 只持久化文件路径、Host ID 和编辑组布局，不将文件内容、私钥内容或未保存文本写入普通配置/日志。

## Monaco

使用本地打包的 Monaco Editor 0.57.0，保留 MIT 许可证。按需引入核心编辑、查找替换、代码折叠、括号匹配、剪贴板和常用语言高亮，避免默认入口额外打包的 TypeScript/LSP 运行时；编辑器首次打开才加载。Worker 来自本机应用资源，不访问 CDN。JSON Worker 禁止远程 Schema 请求。

支持 Ctrl+S、Ctrl+Shift+S、撤销/重做、Ctrl+F/Ctrl+H、行号、缩进和语言配置。使用 Rovide 主题 token 配置 Monaco，背景与终端和应用保持一致。

参考：[Monaco ESM/Vite 集成](https://github.com/microsoft/monaco-editor/blob/main/docs/integrate-esm.md)。

## 保存协议

1. 快照包含 SHA-256、大小、Unix 权限、UID/GID、mtime、规范路径及 UTF-8 BOM 信息；保留原始 CRLF/LF 内容。
2. 保存前重新读取快照，与打开时或用户明确确认的远程版本比较。差异返回结构化 Conflict，不覆盖。
3. 在目标目录以随机文件名、独占创建和 0600 权限写临时文件。写入完成后恢复原权限/UID/GID并检查，服务器支持时调用 fsync。
4. 临时文件准备完成后再检查一次远程版本。若再次变化，删除本次创建的临时文件并返回冲突。
5. 现有文件仅在服务器声明支持 `posix-rename@openssh.com` 时原子替换；不支持时明确拒绝覆盖，提示另存为。符号链接保存指向规范目标，不把链接本身替换成普通文件。
6. 另存为新路径使用 SFTP v3 不覆盖重命名，不声称服务器保证了此操作的原子性；前端保留具体保存状态说明。
7. 失败时保留内存内容与旧版本，可重试；清理失败会报告可能残留的临时路径。连接失败不影响继续编辑，不将普通 PTY 重连声称为进程恢复。

冲突提供重新加载（需确认丢弃本地修改）、Monaco Diff、确认覆盖。确认覆盖以用户刚查看的远程快照为新预期版本；若远端又变动，仍返回冲突。

协议限制：SFTP 没有通用比较并交换（CAS）原语。两次完整检查可检测已发生的变更，但最后检查和 rename 之间仍存在极短竞争窗口，不能保证并发写入的事务隔离。fsync 仅确认临时文件，不声称目录项在掉电后已持久化。标准 SFTP v3 不提供通用 ACL/xattr 保留，本版保留 Unix mode、UID/GID；不能保留时拒绝替换。原子替换会按 POSIX 语义改变 inode，因此不承诺保留硬链接关系。

参考：[OpenSSH SFTP 扩展协议](https://github.com/openssh/openssh-portable/blob/master/PROTOCOL)。

## 文件与外部工具边界

- 编辑限制为 2 MiB、100000 行；二进制、UTF-16/32、无效 UTF-8 不创建文本 Model，显示原因和下载/VS Code 入口。
- 2 MiB 内 PNG/JPEG/GIF/WebP 使用经文件头校验的只读预览。PDF 和其他二进制使用下载或外部工具，本版不嵌入 PDF 引擎。
- VS Code 对本机 SSH Config 来源使用 `code --remote ssh-remote+别名 原始路径`。Rovide 专有 Host 尚未存在于 VS Code Remote-SSH 配置中时明确提示，不擅自修改用户 SSH Config，也不打开本地临时缓存。
- 不安装远端服务，不引入本地文件副本同步、远程 LSP、调试器或 Git 模块。

## 验证记录

- 前端单元测试覆盖加载去重、Host 隔离、保存期间继续输入、失败保留/重试、冲突确认、过期读取、移动编辑组和不持久化文件内容。
- 真实 `a6000_tail` Phase 2 测试已通过（110.01 秒）：原子替换、权限 0640、BOM/CRLF、外部版本冲突、符号链接、另存为、不覆盖既有目标、写失败、连接失败后重新保存、二进制/编码/大文件拦截和临时文件清理。
- 测试只使用远端用户目录下 UUID 目录，完成后按条目清理；无 WSL、云同步或 Agent 测试。
- Windows 桌面原生视觉验收当前受锁屏阻挡，解锁后补充。不得将构建或单元测试冒充拖拽、焦点、Worker 和 Resize 的人工验收。

最终自动化结果：前端 87 项、Rust 29 项单元测试通过；Phase 2 完整真实 SFTP 保存测试复验通过（108.91 秒），另有真实图片预览测试通过（29.50 秒），覆盖文件头验证和精确的数据 URI。桌面构建成功，Monaco/JSON Worker 采用本地资源打包。文件操作沿用现有 SFTP 非交互认证；已连接的交互终端不代表新的 SFTP 通道必然能够认证，失败时仍保留编辑缓冲区。
