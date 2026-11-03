# Host / Key Vault 属性面板与存储边界

2026-11-03。本轮实现 Host 和 Key 共用 360px 右侧属性面板，沿用现有 SSH / PTY / SFTP，不增加远端服务。

## 最小功能集合

- Host：Address、Label、Tags、Port、Username、Identity / Key 引用；仅展示已支持的 ProxyJump / IdentityFile 高级设置。Save Host 和 Connect 分开，Connect 先保存再通过既有 SSH 流程连接。
- Key Vault：密钥/Identity 卡片、搜索、grid/list；Generate Key、New Identity、Import Key；选中条目在右侧查看或修改 Label。
- Host 中导入/创建凭据后自动选中；Host 草稿保留。保护口令的生成流程进入原生 OpenSSH PTY，完成后自动返回原属性面板。
- 面板关闭、切换编辑记录时，对未保存修改确认。
- 不提供尚未支持的 Agent Forwarding、Startup Snippet、ProxyCommand、Env、Encoding 或 Host Theme 开关。

## 认证与密钥材料

Password / Passphrase 由 OpenSSH 终端提示输入；不进入 Host / Identity JSON、普通应用日志或进程参数。生成支持 Ed25519 和 RSA 3072，默认推荐 Passphrase；取消保护需显式确认无口令生成。

导入默认引用外部私钥路径。显式勾选托管时才复制私钥到应用 key_dir，保留原加密状态；不修改源文件。Unix 目录/文件使用 0700/0600，Windows 目录禁用继承并授予当前用户权限。已保存私钥不读取到前端；前端只接收路径、类型、公钥、指纹和来源。OpenSSH 加密私钥可从嵌入的公开部分导出公钥，无需解密；加密 PEM 暂要求先在本机转换为 OpenSSH。

SSH 参数默认使用 StrictHostKeyChecking=ask，首次主机通过原有 SSH 终端展示指纹并确认。不绕过 Host Key 校验。

## 来源与本地保存

| 来源                 | 当前行为                                                                     |
| -------------------- | ---------------------------------------------------------------------------- |
| Local SSH Config     | 本机原文件保持只读；Rovide 单独保存 Tags                                     |
| Local reference      | 只登记本地 IdentityFile 与公开元数据，不移动私钥                             |
| Rovide Local managed | 用户明确选择后复制或生成到应用密钥目录，文件系统权限保护；不等于云加密 Vault |

connections.json 保存 Host；identities.json 保存身份和密钥路径引用；key-references.json 保存稳定 Key ID、Label、来源、路径及公钥元数据，不保存私钥内容和口令。密钥重命名保留 ID。删除 Host 不会删除密钥或 Identity。当前不暴露 Key 删除入口，因此不存在绕过引用检查直接删密钥的操作。

系统文件选择器：Windows 使用系统 OpenFileDialog，macOS 使用系统 choose-file，Linux 尝试现有 zenity；未安装 zenity 时可手动输入路径，不安装任何依赖。原生文件拖拽仅在导入区域接受单个路径。

## WebDAV / 坚果云 / 移动端后续边界

本轮不实现云同步。不能把连接 JSON、明文托管目录直接同步为所谓安全 Vault。后续需要：

1. 云端逻辑 Host / Identity / Key ID 与每台设备的本地路径绑定分离；现有路径引用保持设备本地，不能直接当作移动端路径。
2. 为同步文档增加版本、修订与冲突处理；Key 的稳定 ID 已单独保存，Host / Identity 使用现有 UUID。
3. WebDAV 登录凭据放入平台凭据存储；密码、Passphrase 不进入普通配置和日志。
4. 同步私钥须由用户明确选择，采用经过审核的端到端加密格式；HTTPS / WebDAV 传输本身不能替代私钥加密。未实现前禁止上传密钥材料。
5. 同步来源在 UI 独立标记；移动端先完成安全解锁、设备密钥和冲突策略，再提供托管密钥同步。

## 验证与限制

10 项 Rust 单元测试、19 项前端回归测试通过；覆盖真实 OpenSSH 加密密钥引用、公钥/错误文件拒绝、托管副本、无覆盖生成、稳定 ID 及已有连接/标签回归。前端和 Windows 桌面构建通过。桌面验证 Host 面板布局、输入有效性、未保存确认；未保存测试 Host、未读取或导入用户私钥。

尚未手动验收原生文件拖拽、加密密钥生成的完整 PTY 返回流程和非 Windows 文件选择器；相应代码已编译，后端解析/生成已在临时目录使用测试密钥验证。未测试 WSL，未安装依赖。
