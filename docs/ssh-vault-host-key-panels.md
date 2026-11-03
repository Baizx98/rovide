# Host / Key Vault 交互与安全存储

2026-11-03。本轮沿用 SSH / PTY / SFTP，统一 Host / Key / Identity 卡片与右侧属性面板。

## 已实现

- 点击顶部 SSH Vault 主按钮返回 Hosts，展开箭头仍用于切换 Keychain / Snippets / Logs。
- Host 右键菜单：Quick Connect、Edit host details、Remove；Key 菜单：Edit、Export to host、Remove。悬浮或键盘聚焦时显示右侧编辑按钮。
- 系统 SSH Config 的 Host 与本机 Key 为只读来源，禁止修改标签、重命名或删除；查看及连接不受影响。
- New Host 使用带图标的占位提示输入框，顶部对号保存，底部居中 Connect。Host Chaining、Proxy、Environment Variables 入口直接可见，分别进入独立子页面；编码目前为 UTF-8。
- 独立 Host Chaining 子页面按顺序添加/选择/移除节点。通过 Rovide 自己的 chain-UUID.conf 和 OpenSSH -F / ProxyJump 连接，不改本机 SSH Config。节点使用自身用户名和密钥。最多 8 个节点；嵌套代理/链需展平成同一条链，不能与 ProxyCommand 同时配置。被链引用的 Host 不能删除。
- ProxyCommand 使用已安装的本机程序，不安装代理工具；环境变量使用真实 SetEnv，服务器须允许 AcceptEnv；编码目前只支持 UTF-8，不提供无效选项。
- Import Key 只保留 Label、Private Key、Public Key 和文件上传区域。支持显式粘贴、文件选择及原生文件拖拽；解析公钥/算法/指纹。已保存私钥不载入前端。
- 所有导入均创建受保护的托管副本；不再提供本地引用或云同步勾选项。导入不修改源文件。创建、导入后可从 Host 中直接选用。
- Export to host 只通过已有流程安装公钥，不向服务器发送私钥。删除托管 Key 前检查 Host 与 Identity 引用，仍被引用时列出名称并阻止删除。

## 存储位置与迁移

桌面数据统一位于用户目录的 .rovide：

| 文件/目录             | 用途                                           |
| --------------------- | ---------------------------------------------- |
| connections.json      | Rovide Host 配置                               |
| identities.json       | 可复用 Identity                                |
| key-references.json   | 稳定 Key ID、名称、公钥、类型、托管文件定位    |
| ssh/keys              | OpenSSH 密钥材料，保留原 Passphrase 加密状态   |
| vault/UUID.credential | Windows DPAPI 保护的 Host 密码                 |
| ui-state.json         | 项目、布局、偏好、Snippets、工具与本机运行记录 |
| storage-v2.json       | 存储版本与云同步待配置状态                     |

首次运行复制旧应用数据，改写旧托管路径，并将旧应用的外部密钥引用迁为托管副本；原文件保留。迁移可重复执行。桌面 UI 数据从旧 WebView localStorage 单次迁移，之后写入 .rovide。写入合并并串行化，保存失败可重试；退出前等待落盘，失败时不直接退出。

Windows 根目录使用当前用户 ACL；复制后的密钥重设为受保护目录的继承权限。Unix 目录/密钥使用 0700/0600。权限保护不等于全部私钥都进行了端到端加密：无口令 OpenSSH 私钥仍是无口令文件，推荐生成时设置 Passphrase。

Host / Identity 密码不进入 Host JSON、布局、普通日志或进程参数。Windows 使用 DPAPI 加密保存；只在无代理的直接 SSH 连接、与目标用户名和主机完全匹配的原生密码提示中使用一次。跳板、代理、不同格式提示、SFTP 认证仍走原生认证流程。非 Windows 尚未接入系统凭据保护，拒绝明文保存密码，用户仍可在 SSH 提示中输入。首次 Host Key 验证保持 StrictHostKeyChecking=ask。

## 默认云同步的边界

WebDAV 服务地址、账号、密码由用户在设置中填写，不硬编码。账号整体使用本机 DPAPI 存入 .rovide/vault/webdav.credential；密码不返回前端。设置只保存账号，不触发连接或同步，也没有执行云同步测试。

云同步是 Vault 的默认产品方向，不提供逐条 opt-in 勾选。本轮状态明确为“WebDAV 待配置”，没有实际上传数据，也未实现 WebDAV 传输、跨设备解锁与冲突合并。不能把明文 JSON / OpenSSH 文件或设备绑定的 DPAPI 文件直接上传当作安全同步。下一阶段需配置服务、实现端到端加密格式、稳定 ID 到各设备文件的映射、版本/删除/冲突处理；DPAPI 仅用于本机解锁材料保护。

## 验证与限制

前端全量回归测试与 Rust 测试覆盖存储迁移、失败重试、真实密钥生成/解析/托管、公钥及错误文件拒绝、引用删除保护、稳定 ID、跳板配置、SetEnv 与现有终端模型。Windows 桌面与前端构建通过；原生窗口检查导航、Host 菜单、表单、跳板节点与 Key 导入布局。测试密钥仅在临时目录生成，不读取用户私钥正文。

尚未进行真实多跳网络连接、代理程序执行、保存密码登录、原生文件拖拽及非 Windows 文件选择器验收。加密 PEM 仍需先转换为 OpenSSH；加密 OpenSSH 可在不解密私钥的情况下提取公钥。未测试 WSL，未安装新依赖。

## 界面细化与删除修复（2026-11-03）

- 终端根据真实 normal buffer 的回滚行数显示滚动条；未超过一页、备用屏（如 htop）时隐藏。滑块默认 3px、悬浮 7px，轨道宽度固定，不触发终端重排。
- Host 属性面板打开后，单击另一张卡片的任意区域切换详情；未保存修改仍确认。本机来源使用 ssh -G 展示 Label、真实地址、用户名、端口及 IdentityFile，保持只读。
- Proxy 和 Environment Variables 使用独立子页面，变量支持添加/删除行；保存到 Host 草稿后，再统一保存 Host。Proxy 当前使用已有 OpenSSH ProxyCommand，不伪装成未实现的 HTTP/SOCKS 账号表单。
- 修复由终端生成、但缺少元数据记录的托管密钥不能删除的问题。扫描 ID 包含来源和文件位置，避免相同公钥的不同副本被误识别为同一条目。删除继续检查引用，并验证文件确实位于托管目录。
- Key / Identity 无内容时隐藏相应分类；完全为空时只保留中央提示和新建菜单，能创建、导入 Key 或新建 Identity。
- New Identity 使用 Label、Username、Password、Key 的紧凑输入，填写有效内容后显示顶部对号。Identity 密码与 Host 密码使用同一系统加密存储；仅在 Host 未覆盖密码、且用户名匹配时作为认证来源。未进行真实密码认证测试。
- 连接时通过现有 SSH 引导读取 /etc/os-release 的 ID，并用独立 OSC 元数据传给 xterm；不解析终端显示文本，不增加 SSH 连接。系统结果按 Host ID 持久化。Ubuntu、Debian、Fedora、Arch 使用对应蓝色 SVG 标识，其他发行版使用通用 Linux 图标；升级前已建立的连接需重新连接后识别。
- Logs 改为可筛选、搜索、展开详情的表格，显示真实时间、Host / 用户 / 地址、事件、类别、结束时长、会话 ID、目录和状态详情；旧记录缺失字段显示破折号，不补造历史数据。主机名称与参数使用当前 inventory，非历史快照。不记录终端输出、密码或私钥正文。

本轮 70 项前端测试、16 项 Rust 测试及前端 / Windows 桌面构建通过。原生窗口确认 Host 信息、卡片切换、日志展开；使用已授权 a6000_tail 建立真实终端，确认 Ubuntu 检测和首屏无滚动条，并关闭本次测试终端。删除回归使用临时生成密钥，没有删除用户的 nih 条目。未测试 WSL、云同步或真实密码登录，未安装新依赖。
