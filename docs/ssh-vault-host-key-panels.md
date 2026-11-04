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

## 工具栏、脚本与设置面板（2026-11-03）

- Hosts、Keychain、Logs、Snippets 使用同一 VaultToolbar：40px 高度、统一的页面内边距和底部留白。切换页面不改变搜索栏基线。
- 终端内容保留左侧留白，移除右侧容器内边距；滚动轨道和滑块 right 为 0。滑块仍仅在存在回滚内容时显示，3px / 悬浮 7px，不改变轨道布局。
- Host 发行版标识使用品牌色；应用 SVG、PNG、ICO、ICNS 统一蓝色。favicon 使用版本参数，调用 Windows 内置 ie4uinit 刷新图标缓存；未清理 .rovide 配置、密钥、聊天或布局数据。
- 标签空状态采用居中图标、Add tags 和说明。新建 Host、Key、Identity、Snippet 时显示未持久化的草稿卡片，只有有效保存后才创建实际记录。
- Key 详情只保留全宽 Export to host 按钮。独立子页支持搜索、多选、逐主机结果与打开认证终端；仅安装公钥。任务即使标签未挂载也通过原 PTY 启动，输出保留在对应终端。退出码 0 才显示成功；关闭未完成终端时显示结果未知。Host / Key 页面保持挂载，切换其他 Vault 页面不清除导出进度。
- Snippets 参考 [Termius 官方说明](https://docs.termius.com/terminal/snippets)，实现名称、说明、脚本、Package、搜索、编辑、复制、复制为新草稿和删除；可选择多个已连接的 SSH / 本地 / WSL 终端，Paste 和 Run 分开。Paste 不追加 Enter，未启用括号粘贴的多行脚本会拒绝粘贴；Run 发送脚本并追加 Enter，只显示请求已发送，不解析终端文本来冒充执行成功。不创建额外的 SSH 连接。尚未实现 AI 生成、自动补全或启动脚本。
- 设置改为分类面板：通用、Terminal、SFTP、主题、账户与同步、关于。字体、字号、行高、光标、回滚、终端配色、Host 视图、SFTP 隐藏文件 / 文件夹优先 / 焦点跟随等已接入；更新检查、并行传输数和应用主题属于明确禁用的规划示例。偏好自动保存在 .rovide，WebDAV 账号仍需显式保存，且不发起同步请求。

验证：71 项前端测试、16 项 Rust 测试、前端与 Windows 桌面构建通过；新增测试验证无可见终端时启动多个上传任务、Paste / Run 区别以及现有终端设置热更新。原生窗口检查工具栏、草稿卡片、设置导航及导出选主机页面。没有执行真实公钥安装或远端 Snippet 脚本，没有测试 WSL / 云同步，没有安装新依赖。普通终端进程仍不承诺跨应用重启恢复；关闭应用会结束尚未完成的上传 PTY。

## Host 草稿与配置子页统一（2026-11-03）

- 新建 Host 卡片实时映射草稿中的 Label、地址、用户名与端口；预览不查询空 Host ID，不持久化未保存草稿，密码不进入卡片或普通状态存储。
- Host Chaining、Proxy、Environment Variables 共用 HostOptionFrame：顶部返回与 Save、统一滚动区、键盘 Escape 和未保存确认。子页 Save 更新父 Host 草稿，最终由 Host 页保存 / Connect 提交。Connect 底部不显示分隔横线。
- 跳板页只按用户明确选择添加节点；节点与目标使用主机卡片、系统标识和连接摘要，箭头表达连接顺序。移除无意义的 SSH Config 别名输入和 Done，底部全宽 Clear 清空当前链路草稿，再由 Save 应用。
- Proxy 改为 HTTP / SOCKS5、Hostname、Port、Username、Password 表单；用户名密码不附加“可选”提示。保存代理会移除互斥的跳板链，保存非空跳板链会移除代理。旧 ProxyCommand 不自动丢弃，只有显式保存新表单才替换。
- 内置 stdio 代理进程复用 OpenSSH ProxyCommand 接口，支持 HTTP CONNECT（含 Basic 认证）和 SOCKS5（匿名或用户名密码认证）；无新依赖，无额外安装。参考 [RFC 9110 CONNECT](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.3.6)、[RFC 1928](https://www.rfc-editor.org/rfc/rfc1928)、[RFC 1929](https://www.rfc-editor.org/rfc/rfc1929)。不支持 HTTPS 代理、SOCKS4、HTTP Digest / NTLM。本机代理仍由用户自行提供。
- 代理协议、地址和用户名随 Host 保存，代理密码单独经 Windows DPAPI 加密至 `.rovide/vault/<host-id>.proxy.credential`；不回传已保存密码，不写入命令参数、连接 JSON 或日志。更换代理地址 / 端口 / 协议 / 用户名时，不沿用旧账号密码；SSH 与代理凭据批量写入失败时回滚配置与已有凭据。非 Windows 仍拒绝明文密码存储。
- 环境变量页提供接收条件说明、Add a variable 按钮和成对的 Variable / Value 卡片；删除按钮在悬浮或键盘聚焦时出现。保存验证名称、重复项与控制字符。

验证：71 项前端测试、22 项 Rust 测试通过；新增本机代理握手、认证失败、IPv6、首段 SSH 数据保留、配置隔离和系统加密密码检查。Windows 桌面构建通过；原生子进程在临时配置及本地回环服务器完成 HTTP CONNECT 双向二进制传输，不会访问远端服务器。桌面验收实时地址预览、选择跳板及子页 Save 返回、代理字段、环境变量新增卡片。未保存测试 Host，没有修改用户 SSH Config，未测试实际远程代理网络、WSL 或云同步，未安装新东西。

## 紧凑 Host 属性布局（2026-11-03）

- 端口改为 `SSH on [22] port`，沿用端口验证与默认值。
- 跳板、代理、环境变量和编码合并为一组背景；前三项采用与凭据输入框一致的圆角框，空值显示名称，配置后显示链路、协议 / 地址 / 端口或变量摘要。
- Tags、Password 输入提示移除额外说明，缩短 Host 和配置子页文案。
- 编码仍实际使用 UTF-8。下拉列出 GB18030、Big5、Shift_JIS、ISO-8859-1，但明确禁用并标记“未支持”：当前 Windows OpenSSH / ConPTY 链路未实现这些编码的双向转换，不能声称选择后生效。本轮没有新增依赖或安装软件，编码转换为后续待办。

验证：71 项前端测试通过；前端及 Windows 桌面构建检查。仅调整界面与文案，SSH、代理、PTY、SFTP 逻辑保持原样。
桌面应用已启动，但截图时 Windows 已锁定，本轮未完成视觉验收。

## 看板与连接流程（2026-11-04）

- 向下拆分默认比例由 72/28 改为 50/50，保留用户拖动调整。分屏标题栏可拖动重排、跨看板移动，也可拖回顶部成为独立标签；仍保留还原按钮。
- 多终端分屏标签显示“看板 N”；Host 右键菜单新增 Add to 看板 子菜单，直接把新终端加入选定看板。单终端标签维持 Host 名称。
- 顶部 Agent Workspace 简化为 Workspace，断开提示移除横线、强化文字，缩小分屏标题与内容间距。
- 新 Host 点击列表空白处：有地址则通过原 Host 保存流程保存并收起，密码仍走系统加密；只有名称则保留无凭据正文的草稿卡片于 .rovide UI 状态。名称和地址均为空时确认 Discard。缺少用户名的应用 Host 连接前弹出 Username，关闭或继续并保存。本机 SSH Config 仍沿用其解析出的用户名。
- 初次连接状态页显示 Host、地址、连接状态及真实终端日志 / 认证区域；失败后可重连、关闭或打开右侧 Host 编辑。成功连接过的终端断开后保留输出与底部提示，不替换成首次连接页。不补造 DNS / 网络阶段日志。

71 项前端测试通过，包含等分布局回归。Windows 桌面构建验收记录见本轮结果。未测试 WSL、云同步，未安装依赖。

## Board 顶栏与 WebDAV 验证（2026-11-04）

- 标签与右键菜单统一为 Board / Add to Board。多终端 Board 内不显示独立连接卡片，仅在终端底部显示 Connecting，保留实际输出与认证输入。
- 顶部拆为无可见滚动条的标签滚动区，以及固定的 New / SFTP 操作区；滚轮映射横向滚动，激活标签更长并滚动至可见位置。
- 原生最小宽度为 680px；950px 以下 Workspace / SSH Vault 收为图标，使用宽度、文字透明度的缓动过渡，并遵循减少动态效果设置。
- 独立初次连接界面使用居中状态卡片、状态图标、重试 / 编辑 / 关闭按钮及真实终端日志区域；连接动画只表达正在连接，不推测网络阶段。
- WebDAV 设置提供 Custom、坚果云、Nextcloud 地址模板及 HTTP / HTTPS 选择。坚果云模板参考官方帮助 https://help.jianguoyun.com/?tag=webdav 。用户点击验证时才发起 Depth:0 PROPFIND；207 表示 WebDAV 可读取，不代表写入权限或同步完成。认证失败、普通 HTML 服务和重定向明确报错。
- 验证使用已有系统 curl，校验 TLS 证书、不跟随重定向；凭据经 stdin 输入，不出现在参数或日志。仅在地址及账号与已保存记录完全匹配时复用安全存储的密码。验证不会保存新账号或写入远程文件。

验证：71 项前端测试、23 项 Rust 测试通过。WebDAV 回归只使用本地回环测试服务，覆盖 207 / 401 / 200 / 302；没有访问真实云盘，没有测试 WSL，没有安装依赖。实际界面拖动及窄窗口仍需桌面验收。

桌面启动后已检查 Board 名称、右侧操作区、激活标签宽度及居中连接卡片。修正恢复标签的空日志框：仅收到实际终端输出后展示日志区；重连使用独立主按钮。最终构建与 71 项前端测试通过。多标签满载滚轮、680px 窄窗口与真实远程认证尚未完整人工验收。

## 单卡片连接页与互斥侧栏（2026-11-04）

- 标签名称占据可伸缩空间，关闭按钮固定在标签右端；上下 / 左右分隔条统一为 6px。
- Board 默认名称改为字母序号（A…Z、AA…），Host 的 Add to Board 子菜单统一使用面板图标、紧凑列表、圆角及焦点反馈；靠近窗口右缘时向左展开。
- 初次连接改为单卡片，顶部主机与连接摘要、Show logs / Hide logs，横向不定进度动效及底部操作；日志默认折叠，失败时展开。日志仍是同一个真实 xterm 实例，包含认证提示和输入，不解析或伪造连接阶段与百分比。
- 顶部改为 Sidebar 按钮；侧栏顶部提供 SFTP / Snippets 互斥切换及关闭。Snippets 复用现有终端工具与粘贴逻辑。SFTP 在 Snippets 模式下隐藏且停止可见刷新。
- 窄窗口中为 SSH Vault 下拉菜单保留独立空间，避免图标与箭头重叠。

72 项前端测试通过，前端构建通过；Windows 构建和桌面验收结果见本轮报告。没有测试 WSL、云同步，没有安装新依赖。

桌面已检查加宽标签右端的关闭按钮、Sidebar 入口，以及 SFTP / Snippets 互斥切换。去掉 SFTP 内部重复标题与关闭入口，保留共享侧栏的关闭按钮。没有向远端服务器执行测试命令；连接动效、实际认证与最窄宽度仍需进一步人工验收，不声称达到像素级一致。

## UTF-8 边界与精简 Snippets（2026-11-04）

- 横向分隔条的悬浮伪元素显式覆盖旧纵向布局样式，高亮与左右分隔条使用相同的 2px inset；实际拖动宽度仍为 6px。
- 终端侧栏仅保留 Snippets 列表，删除历史切换、读取逻辑、历史错误状态和说明 / 空状态文案。复制 / 插入反馈可关闭，3.5 秒自动消失，切换终端立即清除。
- 加号紧跟最后一张标签；只有标签超出可用宽度时，滚动区收缩，将加号留在右侧。Sidebar 按钮继续固定在右侧。
- Host / Key 共用的 VaultCard 禁止文字选择。SFTP 文件错误新增关闭入口，失败信息不再只能靠重试清除。
- 新增统一 UTF-8 解码工具：接受 UTF-8 BOM，拒绝非法 UTF-8、UTF-16/32 及二进制预览；本地 / SFTP 预览、JSON 配置、SSH 输出、文件选择器采用明确的 UTF-8 边界。应用新写入文本仍为 UTF-8，不静默转码用户原文件。
- 远程项目 Python 脚本使用 UTF-8 BOM 兼容读取，JSON 输出采用 ASCII 转义以避免远端 locale 影响 Unicode 传输；前端正常还原中文及 emoji。
- SSH 自动认证按原始字节匹配提示，避免中文用户名的 UTF-8 多字节字符跨块时被逐块有损解码。Windows whoami 只解析 ASCII SID 字段，icacls 仅检查退出结果，不把本地化控制台消息误当应用文本；系统 ACL 行为保持生效。
- Host 编码选项只保留 UTF-8，移除尚未支持的其他编码占位。已有 GBK / UTF-16 等文件需要先转换为 UTF-8，应用明确提示并保持文件原样。

验证：72 项前端测试、26 项 Rust 测试通过；涵盖中文 / emoji、BOM、非法编码、二进制以及跨块认证提示，并回归 Windows 密钥 ACL、密钥导入和保护存储。未执行 WSL 或云同步测试，未安装依赖。

桌面已确认新建标签后加号跟随最后一个标签，Sidebar 继续固定在右侧；Snippets 空列表下不显示历史开关、说明或空状态文案。Windows 桌面构建通过。
