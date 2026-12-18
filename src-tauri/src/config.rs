use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeSet,
    fs,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Route {
    pub name: String,
    pub target: String,
    pub port: u16,
    #[serde(default)]
    pub jump_hosts: Vec<String>,
}
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
pub struct Workspace {
    pub route_name: String,
    pub routes: Vec<Route>,
    pub directory: String,
    pub sftp: String,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Host {
    #[serde(default)]
    pub workspace: Workspace,
    pub id: String,
    pub name: String,
    pub target: String,
    pub username: Option<String>,
    pub port: Option<u16>,
    pub identity_file: Option<String>,
    #[serde(default)]
    pub identity_id: Option<String>,
    #[serde(default)]
    pub proxy_jump: Option<String>,
    #[serde(default)]
    pub jump_hosts: Vec<String>,
    #[serde(default)]
    pub proxy_command: Option<String>,
    #[serde(default)]
    pub proxy: Option<crate::proxy::ProxySettings>,
    #[serde(default)]
    pub environment: String,
    #[serde(skip)]
    pub runtime_config: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    pub group: String,
    pub source: String,
}

#[derive(Debug, Default, Serialize, Deserialize)]
pub struct HostDocument {
    pub version: u32,
    pub hosts: Vec<Host>,
}

#[derive(Clone)]
pub struct ConfigStore {
    pub root: PathBuf,
    pub home: PathBuf,
    pub(crate) lock: Arc<Mutex<()>>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Identity {
    pub id: String,
    pub name: String,
    pub username: String,
    pub identity_file: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostInventory {
    pub hosts: Vec<Host>,
    pub warnings: Vec<String>,
    pub system_config_path: String,
    pub app_config_path: String,
    pub key_directory: String,
}

pub fn validate_host(host: &Host) -> Result<(), String> {
    let w = &host.workspace;
    if w.routes.len() > 16
        || w.route_name.len() > 96
        || w.route_name.chars().any(char::is_control)
        || (!w.directory.is_empty()
            && (!w.directory.starts_with('/')
                || w.directory.len() > 2048
                || w.directory.chars().any(char::is_control)))
        || !matches!(w.sftp.as_str(), "" | "manual" | "off" | "auto")
    {
        return Err("请检查线路、SFTP 策略和远端绝对路径".into());
    }
    for route in &w.routes {
        if route.name.trim().is_empty()
            || route.name.len() > 96
            || route.name.chars().any(char::is_control)
            || route.target.len() > 255
        {
            return Err("线路名称或地址无效".into());
        }
        let alternate = Host {
            workspace: Workspace::default(),
            target: route.target.clone(),
            port: Some(route.port),
            jump_hosts: route.jump_hosts.clone(),
            ..host.clone()
        };
        validate_host(&alternate)?;
    }
    if let Some(proxy) = &host.proxy {
        proxy.validate()?;
        if host.proxy_command.is_some() || host.proxy_jump.is_some() || !host.jump_hosts.is_empty()
        {
            return Err("Proxy 与 Host Chaining 不能同时设置".into());
        }
    }
    if host.name.trim().is_empty() || host.name.len() > 120 {
        return Err("主机名称需为 1–120 个字符".into());
    }
    if host.target.is_empty()
        || host.target.starts_with('-')
        || host
            .target
            .chars()
            .any(|c| c.is_whitespace() || c.is_control() || "/@\\".contains(c))
    {
        return Err("主机地址应为 SSH 别名、主机名或 IP，不含用户名、空格或选项".into());
    }
    if host.port == Some(0) {
        return Err("端口不能为 0".into());
    }
    if host.tags.len() > 32
        || host
            .tags
            .iter()
            .any(|t| t.len() > 64 || t.chars().any(char::is_control))
    {
        return Err("标签最多 32 个，每个不超过 64 字符".into());
    }
    if host.proxy_jump.as_ref().is_some_and(|v| {
        v.is_empty()
            || v.starts_with('-')
            || v.len() > 1024
            || !v
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || ".-_@:,[]".contains(c))
    }) {
        return Err("跳板格式为 user@host:port，可用逗号连接多个 SSH 别名；不允许命令".into());
    }
    if host.username.as_ref().is_some_and(|s| {
        s.is_empty()
            || s.chars()
                .any(|c| c.is_whitespace() || c.is_control() || "/@\\".contains(c))
    }) {
        return Err("SSH 用户名无效".into());
    }
    if host
        .identity_file
        .as_ref()
        .is_some_and(|s| s.is_empty() || s.contains(['\n', '\r', '\0']))
    {
        return Err("私钥路径无效".into());
    }
    if host
        .proxy_command
        .as_ref()
        .is_some_and(|v| v.len() > 4096 || v.contains(['\0', '\n', '\r']))
    {
        return Err("ProxyCommand 格式无效".into());
    }
    if host.proxy_command.is_some() && (host.proxy_jump.is_some() || !host.jump_hosts.is_empty()) {
        return Err("Proxy 与 Host Chaining 不能同时设置".into());
    }
    if host.jump_hosts.len() > 8 || host.jump_hosts.iter().any(|id| id == &host.id) {
        return Err("Host Chaining 最多 8 个节点，不能引用自身".into());
    }
    crate::ssh::environment_options(&host.environment)?;
    Ok(())
}

impl ConfigStore {
    pub fn ui_value(&self, key: &str) -> Result<Option<String>, String> {
        let values: std::collections::BTreeMap<String, String> = self.read_json("ui-state.json")?;
        Ok(values.get(key).cloned())
    }
    pub fn save_ui_value(&self, key: String, value: Option<String>) -> Result<(), String> {
        if ![
            "rovide:preferences",
            "rovide:vault-data",
            "rovide:dock-layouts",
            "rovide:vault-tabs",
            "rovide:config",
            "rovide:tools",
            "rovide:remote-editors",
        ]
        .contains(&key.as_str())
            || value.as_ref().is_some_and(|v| v.len() > 16 * 1024 * 1024)
        {
            return Err("界面配置键或大小无效".into());
        }
        let _guard = self.lock.lock().map_err(|e| e.to_string())?;
        let mut values: std::collections::BTreeMap<String, String> =
            self.read_json("ui-state.json")?;
        if let Some(v) = value {
            values.insert(key, v);
        } else {
            values.remove(&key);
        }
        self.write_json("ui-state.json", &values)
    }

    pub fn key_records(&self) -> Result<Vec<crate::ssh::PublicKey>, String> {
        self.read_json("key-references.json")
    }
    pub fn save_key_record(
        &self,
        mut key: crate::ssh::PublicKey,
    ) -> Result<crate::ssh::PublicKey, String> {
        let _guard = self.lock.lock().map_err(|e| e.to_string())?;
        let mut keys = self.key_records()?;
        let same_file = |k: &crate::ssh::PublicKey| {
            crate::key_vault::same_key_file(&k.private_path, &key.private_path)
        };
        if let Some(previous) = keys.iter().find(|k| same_file(k)) {
            if !previous.id.is_empty() {
                key.id = previous.id.clone();
            }
        }
        keys.retain(|k| !same_file(k));
        keys.push(key.clone());
        self.write_json("key-references.json", &keys)?;
        Ok(key)
    }
    pub(crate) fn read_json<T: serde::de::DeserializeOwned + Default>(
        &self,
        name: &str,
    ) -> Result<T, String> {
        let p = self.root.join(name);
        if !p.exists() {
            return Ok(T::default());
        }
        serde_json::from_slice(crate::utf8::without_bom(
            &fs::read(p).map_err(|e| e.to_string())?,
        ))
        .map_err(|e| e.to_string())
    }
    pub(crate) fn write_json<T: Serialize>(&self, name: &str, value: &T) -> Result<(), String> {
        fs::create_dir_all(&self.root).map_err(|e| e.to_string())?;
        let path = self.root.join(format!("{}.tmp", uuid::Uuid::new_v4()));
        let bytes = serde_json::to_vec_pretty(value).map_err(|e| e.to_string())?;
        use std::io::Write;
        let mut f = fs::OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(&path)
            .map_err(|e| e.to_string())?;
        f.write_all(&bytes)
            .and_then(|_| f.sync_all())
            .map_err(|e| e.to_string())?;
        drop(f);
        fs::rename(&path, self.root.join(name)).map_err(|e| e.to_string())
    }
    pub(crate) fn in_key_dir(&self, path: &Path) -> bool {
        let Ok(root) = fs::canonicalize(self.key_dir()) else {
            return false;
        };
        path.parent()
            .and_then(|parent| fs::canonicalize(parent).ok())
            .is_some_and(|parent| parent.starts_with(&root))
            && (!path.exists() || fs::canonicalize(path).is_ok_and(|file| file.starts_with(root)))
    }
    pub fn remove_key(&self, id: &str) -> Result<(), String> {
        let _guard = self.lock.lock().map_err(|e| e.to_string())?;
        let mut records = self.key_records()?;
        let key = crate::ssh::list_keys(self)?
            .into_iter()
            .find(|k| k.id == id)
            .ok_or("密钥不存在，请刷新列表")?;
        let path = Path::new(&key.private_path);
        if key.source != "managed" || !self.in_key_dir(path) {
            return Err("本机密钥为只读来源".into());
        }
        let root = fs::canonicalize(self.key_dir()).map_err(|_| "托管密钥目录不可访问")?;
        for file in [path.to_path_buf(), path.with_extension("pub")] {
            if file.exists()
                && !fs::canonicalize(file)
                    .map_err(|_| "无法验证密钥文件位置")?
                    .starts_with(&root)
            {
                return Err("拒绝删除托管目录之外的文件".into());
            }
        }
        let mut users: Vec<String> = self
            .read()?
            .into_iter()
            .filter(|h| {
                h.identity_file
                    .as_deref()
                    .is_some_and(|p| crate::key_vault::same_key_file(p, &key.private_path))
            })
            .map(|h| h.name)
            .collect();
        users.extend(
            self.identities()?
                .into_iter()
                .filter(|i| {
                    i.identity_file
                        .as_deref()
                        .is_some_and(|p| crate::key_vault::same_key_file(p, &key.private_path))
                })
                .map(|i| format!("Identity: {}", i.name)),
        );
        if !users.is_empty() {
            return Err(format!("密钥仍被引用，请先解除关联：{}", users.join(", ")));
        }
        records.retain(|k| k.id != id);
        self.write_json("key-references.json", &records)?;
        for p in [path.to_path_buf(), path.with_extension("pub")] {
            if p.is_file() {
                fs::remove_file(p).map_err(|_| "记录已移除，但密钥文件清理失败")?;
            }
        }
        Ok(())
    }
    pub fn identities(&self) -> Result<Vec<Identity>, String> {
        self.read_json("identities.json")
    }
    pub fn save_identity(&self, mut value: Identity) -> Result<Identity, String> {
        if value.name.trim().is_empty()
            || value.name.len() > 120
            || value.username.is_empty()
            || value.username.starts_with('-')
            || value
                .username
                .chars()
                .any(|c| c.is_control() || c.is_whitespace() || "/@\\".contains(c))
            || value
                .identity_file
                .as_ref()
                .is_some_and(|p| p.is_empty() || p.contains(['\0', '\n', '\r']))
        {
            return Err("Identity 名称、用户名或密钥路径无效".into());
        }
        if let Some(path) = value.identity_file.clone() {
            if !self.in_key_dir(Path::new(&path)) {
                value.identity_file = Some(
                    crate::key_vault::register(
                        self,
                        Path::new(&path),
                        Path::new(&path)
                            .file_name()
                            .unwrap_or_default()
                            .to_str()
                            .unwrap_or("Key"),
                        true,
                    )?
                    .private_path,
                );
            }
        }
        let _guard = self.lock.lock().map_err(|e| e.to_string())?;
        let mut values = self.identities()?;
        if value.id.is_empty() {
            value.id = uuid::Uuid::new_v4().to_string();
        }
        values.retain(|v| v.id != value.id);
        values.push(value.clone());
        self.write_json("identities.json", &values)?;
        Ok(value)
    }
    pub(crate) fn rollback_identity(
        &self,
        id: &str,
        previous: Option<Identity>,
    ) -> Result<(), String> {
        let _guard = self.lock.lock().map_err(|e| e.to_string())?;
        let mut values = self.identities()?;
        values.retain(|v| v.id != id);
        if let Some(previous) = previous {
            values.push(previous);
        }
        self.write_json("identities.json", &values)
    }
    pub fn set_tags(&self, id: &str, tags: Vec<String>) -> Result<(), String> {
        let host = self.host(id)?;
        if host.source == "system" {
            return Err("本机 SSH Config 为只读来源".into());
        }
        validate_host(&Host {
            tags: tags.clone(),
            ..host
        })?;
        let _guard = self.lock.lock().map_err(|e| e.to_string())?;
        if !id.starts_with("system:") {
            let mut hosts = self.read()?;
            let host = hosts.iter_mut().find(|h| h.id == id).ok_or("主机不存在")?;
            host.tags = tags;
            return self.write(hosts);
        }
        let mut values: std::collections::BTreeMap<String, Vec<String>> =
            self.read_json("host-tags.json")?;
        values.insert(id.into(), tags);
        self.write_json("host-tags.json", &values)
    }
    pub fn new(root: PathBuf, home: PathBuf) -> Self {
        Self {
            root,
            home,
            lock: Arc::new(Mutex::new(())),
        }
    }
    pub fn path(&self) -> PathBuf {
        self.root.join("connections.json")
    }
    pub fn key_dir(&self) -> PathBuf {
        self.root.join("ssh").join("keys")
    }

    pub(crate) fn read(&self) -> Result<Vec<Host>, String> {
        let path = self.path();
        if !path.exists() {
            return Ok(vec![]);
        }
        let doc: HostDocument = serde_json::from_slice(crate::utf8::without_bom(
            &fs::read(path).map_err(|e| format!("读取主机配置失败：{e}"))?,
        ))
        .map_err(|e| format!("主机配置 JSON 损坏，未覆盖原文件：{e}"))?;
        if doc.version != 1 {
            return Err(format!("不支持主机配置版本 {}", doc.version));
        }
        for host in &doc.hosts {
            validate_host(host)?;
        }
        Ok(doc
            .hosts
            .into_iter()
            .map(|mut h| {
                h.source = "app".into();
                h
            })
            .collect())
    }

    fn write(&self, hosts: Vec<Host>) -> Result<(), String> {
        fs::create_dir_all(&self.root).map_err(|e| e.to_string())?;
        let bytes = serde_json::to_vec_pretty(&HostDocument { version: 1, hosts })
            .map_err(|e| e.to_string())?;
        // A same-directory temporary file is flushed before replacing the document.
        let pending = self
            .root
            .join(format!("connections-{}.tmp", uuid::Uuid::new_v4()));
        use std::io::Write;
        let result = (|| {
            let mut file = fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&pending)
                .map_err(|e| e.to_string())?;
            file.write_all(&bytes)
                .and_then(|_| file.sync_all())
                .map_err(|e| e.to_string())?;
            drop(file);
            fs::rename(&pending, self.path()).map_err(|e| e.to_string())
        })();
        if result.is_err() {
            let _ = fs::remove_file(pending);
        }
        result
    }

    pub fn inventory(&self) -> Result<HostInventory, String> {
        let _guard = self.lock.lock().map_err(|e| e.to_string())?;
        let mut hosts = self.read()?;
        let mut warnings = vec![];
        let mut aliases = BTreeSet::new();
        let mut visited = BTreeSet::new();
        let ssh_dir = self.home.join(".ssh");
        discover_aliases(
            &ssh_dir.join("config"),
            &ssh_dir,
            &mut aliases,
            &mut visited,
            &mut warnings,
            0,
        );
        hosts.extend(aliases.into_iter().map(|alias| Host {
            id: format!("system:{alias}"),
            name: alias.clone(),
            target: alias,
            username: None,
            port: None,
            identity_file: None,
            identity_id: None,
            proxy_jump: None,
            jump_hosts: vec![],
            proxy_command: None,
            proxy: None,
            environment: String::new(),
            workspace: Default::default(),
            runtime_config: None,
            tags: vec![],
            group: "本机 SSH Config".into(),
            source: "system".into(),
        }));
        let tags: std::collections::BTreeMap<String, Vec<String>> =
            self.read_json("host-tags.json")?;
        for host in &mut hosts {
            if let Some(value) = tags.get(&host.id) {
                host.tags = value.clone();
            }
        }
        Ok(HostInventory {
            hosts,
            warnings,
            system_config_path: ssh_dir.join("config").display().to_string(),
            app_config_path: self.path().display().to_string(),
            key_directory: self.key_dir().display().to_string(),
        })
    }

    fn raw_host(&self, id: &str) -> Result<Host, String> {
        let mut host = self
            .inventory()?
            .hosts
            .into_iter()
            .find(|h| h.id == id)
            .ok_or_else(|| "主机不存在，请刷新列表".to_string())?;
        if let Some(id) = &host.identity_id {
            let identity = self
                .identities()?
                .into_iter()
                .find(|v| &v.id == id)
                .ok_or("关联的 Identity 不存在")?;
            if host.username.is_none() {
                host.username = Some(identity.username);
            }
            if host.identity_file.is_none() {
                host.identity_file = identity.identity_file;
            }
        }
        Ok(host)
    }

    pub fn host(&self, id: &str) -> Result<Host, String> {
        self.on_route(id, None)
    }

    pub fn on_route(&self, id: &str, route: Option<Route>) -> Result<Host, String> {
        let mut host = self.raw_host(id)?;
        if let Some(r) = route {
            if !(host.target == r.target
                && host.port.unwrap_or(22) == r.port
                && host.jump_hosts == r.jump_hosts)
            {
                let saved = host
                    .workspace
                    .routes
                    .iter()
                    .find(|x| {
                        x.target == r.target && x.port == r.port && x.jump_hosts == r.jump_hosts
                    })
                    .ok_or("线路已变更，请重新连接")?;
                host.target = saved.target.clone();
                host.port = Some(saved.port);
                host.jump_hosts = saved.jump_hosts.clone();
                validate_host(&host)?;
            }
        }
        if !host.jump_hosts.is_empty() {
            crate::key_vault::secure_dir(self)?;
            let quote = |v: &str| format!("\"{}\"", v.replace('\\', "/").replace('\"', "\\\""));
            let mut text = String::new();
            let local = self.home.join(".ssh/config");

            let mut aliases = vec![];
            for (i, id) in host.jump_hosts.iter().enumerate() {
                let jump = self.raw_host(id)?;
                if !jump.jump_hosts.is_empty()
                    || jump.proxy_jump.is_some()
                    || jump.proxy_command.is_some()
                    || jump.proxy.is_some()
                {
                    return Err("跳板节点自身包含代理或链；请将节点按顺序添加到同一条链".into());
                }
                let alias = format!("rovide-hop-{i}");
                text.push_str(&format!("Host {alias}\n  StrictHostKeyChecking ask\n"));
                // Resolve read-only SSH aliases first so HostName, User and keys keep working.
                let resolved = crate::ssh::resolve(&jump)?;
                text.push_str(&format!(
                    "  HostName {}\n  User {}\n  Port {}\n",
                    quote(&resolved.hostname),
                    quote(&resolved.username),
                    resolved.port
                ));
                for key in resolved.identity_files {
                    text.push_str(&format!("  IdentityFile {}\n", quote(&key)));
                }
                aliases.push(alias);
            }
            text.push_str("Host *\n");
            if local.is_file() {
                text.push_str(&format!(
                    "Include {}\n",
                    quote(&local.display().to_string())
                ));
            }
            let path = self.root.join(format!("chain-{}.conf", host.id));
            // This file belongs to Rovide; the user's SSH Config remains untouched.
            fs::write(&path, text).map_err(|_| "无法写入跳板配置")?;
            host.runtime_config = Some(path.display().to_string());
            host.proxy_jump = Some(aliases.join(","));
        }
        if host.proxy.is_some() {
            host.proxy_command = Some(crate::proxy::command(self, &host.id)?);
            host.proxy = None; // Runtime-only command; saved structured settings stay unchanged.
        }
        Ok(host)
    }

    pub fn save(&self, mut host: Host) -> Result<Host, String> {
        validate_host(&host)?;
        if host.source == "system" || host.id.starts_with("system:") {
            return Err("SSH Config 是只读来源，请在原文件中编辑".into());
        }
        for id in &host.jump_hosts {
            let jump = self.raw_host(id)?;
            if !jump.jump_hosts.is_empty()
                || jump.proxy_jump.is_some()
                || jump.proxy_command.is_some()
                || jump.proxy.is_some()
            {
                return Err("跳板节点自身包含代理或链；请按顺序添加节点".into());
            }
        }
        if let Some(path) = host.identity_file.clone() {
            if !self.in_key_dir(Path::new(&path)) {
                host.identity_file = Some(
                    crate::key_vault::register(
                        self,
                        Path::new(&path),
                        Path::new(&path)
                            .file_name()
                            .unwrap_or_default()
                            .to_str()
                            .unwrap_or("Key"),
                        true,
                    )?
                    .private_path,
                );
            }
        }
        let _guard = self.lock.lock().map_err(|e| e.to_string())?;
        let mut hosts = self.read()?;
        if hosts.iter().any(|h| h.id != host.id && h.name == host.name) {
            return Err("应用中已有同名主机".into());
        }
        if host.id.is_empty() {
            host.id = uuid::Uuid::new_v4().to_string();
        } else if !hosts.iter().any(|h| h.id == host.id) {
            return Err("要编辑的主机不存在".into());
        }
        host.source = "app".into();
        hosts.retain(|h| h.id != host.id);
        hosts.push(host.clone());
        self.write(hosts)?;
        Ok(host)
    }

    pub fn remove(&self, id: &str) -> Result<(), String> {
        let _guard = self.lock.lock().map_err(|e| e.to_string())?;
        if id.starts_with("system:") {
            return Err("不能从应用删除本机 SSH Config 条目".into());
        }
        let mut hosts = self.read()?;
        let users: Vec<_> = hosts
            .iter()
            .filter(|h| {
                h.jump_hosts.iter().any(|v| v == id)
                    || h.workspace
                        .routes
                        .iter()
                        .any(|r| r.jump_hosts.iter().any(|v| v == id))
            })
            .map(|h| h.name.as_str())
            .collect();
        if !users.is_empty() {
            return Err(format!("主机仍被跳板链引用：{}", users.join(", ")));
        }
        hosts.retain(|h| h.id != id);
        self.write(hosts)
    }
}

fn discover_aliases(
    path: &Path,
    ssh_dir: &Path,
    aliases: &mut BTreeSet<String>,
    visited: &mut BTreeSet<PathBuf>,
    warnings: &mut Vec<String>,
    depth: usize,
) {
    if !path.exists() {
        return;
    }
    if depth > 16 {
        warnings.push("SSH Include 嵌套超过 16 层，停止扫描".into());
        return;
    }
    let canonical = match path.canonicalize() {
        Ok(p) => p,
        Err(e) => {
            warnings.push(e.to_string());
            return;
        }
    };
    if !visited.insert(canonical) {
        return;
    }
    let text = match fs::read_to_string(path) {
        Ok(s) => s.trim_start_matches('\u{feff}').to_owned(),
        Err(e) => {
            warnings.push(format!("{}: {e}", path.display()));
            return;
        }
    };
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let Some(pos) = line.find(|c: char| c.is_whitespace() || c == '=') else {
            continue;
        };
        let directive = line[..pos].to_ascii_lowercase();
        if directive != "host" && directive != "include" {
            continue;
        }
        let values = match shell_words::split(
            line[pos..].trim_start_matches(|c: char| c.is_whitespace() || c == '='),
        ) {
            Ok(v) => v,
            Err(e) => {
                warnings.push(format!("{}: {e}", path.display()));
                continue;
            }
        };
        for value in values {
            if value.starts_with('#') {
                break;
            }
            if directive == "host" {
                if !value.contains(['*', '?', '!']) && !value.starts_with('-') {
                    aliases.insert(value);
                }
            } else {
                let include = if let Some(suffix) = value.strip_prefix("~/") {
                    ssh_dir.parent().unwrap_or(ssh_dir).join(suffix)
                } else if Path::new(&value).is_absolute() {
                    PathBuf::from(value)
                } else {
                    ssh_dir.join(value)
                };
                match glob::glob(&include.to_string_lossy()) {
                    Ok(paths) => {
                        for next in paths.flatten() {
                            discover_aliases(&next, ssh_dir, aliases, visited, warnings, depth + 1);
                        }
                    }
                    Err(e) => warnings.push(format!("Include: {e}")),
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn identity_rollback_preserves_other_records() {
        let tmp = tempfile::tempdir().unwrap();
        let store = ConfigStore::new(tmp.path().join(".rovide"), tmp.path().join("home"));
        let first = store
            .save_identity(Identity {
                id: String::new(),
                name: "First".into(),
                username: "dev".into(),
                identity_file: None,
            })
            .unwrap();
        let second = store
            .save_identity(Identity {
                id: String::new(),
                name: "Other".into(),
                username: "other".into(),
                identity_file: None,
            })
            .unwrap();
        let mut changed = first.clone();
        changed.name = "Changed".into();
        store.save_identity(changed).unwrap();
        store
            .rollback_identity(&first.id, Some(first.clone()))
            .unwrap();
        assert_eq!(
            store
                .identities()
                .unwrap()
                .iter()
                .find(|i| i.id == first.id)
                .unwrap()
                .name,
            "First"
        );
        store.rollback_identity(&first.id, None).unwrap();
        let records = store.identities().unwrap();
        assert_eq!(records.len(), 1);
        assert_eq!(records[0].id, second.id);
    }
    #[test]
    fn chain_and_environment_use_app_owned_config_only() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path().join("home");
        fs::create_dir_all(home.join(".ssh")).unwrap();
        let original = "Host hop-alias\n HostName 127.0.0.2\n User hopuser\n Port 2201\n";
        fs::write(home.join(".ssh/config"), original).unwrap();
        let store = ConfigStore::new(tmp.path().join(".rovide"), home.clone());
        let jump:Host=serde_json::from_value(serde_json::json!({"id":"","name":"Hop","target":"127.0.0.2","username":"hopuser","port":2201,"identityFile":null,"group":"","source":"app"})).unwrap();
        let jump = store.save(jump).unwrap();
        let target:Host=serde_json::from_value(serde_json::json!({"id":"","name":"Target","target":"127.0.0.3","username":"testuser","port":22,"identityFile":null,"group":"","source":"app","jumpHosts":[jump.id],"environment":"EDITOR=vim\nROVIDE_TEST=two words"})).unwrap();
        let target = store.save(target).unwrap();
        let resolved = store.host(&target.id).unwrap();
        assert!(crate::ssh::resolve(&resolved).is_ok());
        let args = crate::ssh::ssh_arguments(&resolved).unwrap();
        assert!(args
            .windows(2)
            .any(|a| a[0] == "-J" && a[1] == "rovide-hop-0"));
        assert!(args
            .iter()
            .any(|a| a.contains("SetEnv=") && a.contains("two words")));
        let path = resolved.runtime_config.unwrap();
        assert!(Path::new(&path).starts_with(&store.root));
        let generated = fs::read_to_string(path).unwrap();
        assert!(generated.contains("Port 2201"));
        assert_eq!(
            fs::read_to_string(home.join(".ssh/config")).unwrap(),
            original
        );
        assert!(crate::ssh::environment_options("-o=bad").is_err());
    }
    #[test]
    fn independent_hosts_and_includes() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path().join("home");
        let ssh = home.join(".ssh");
        fs::create_dir_all(ssh.join("conf.d")).unwrap();
        fs::write(
            ssh.join("config"),
            "Host lab alias # note\nHost * !excluded\nInclude conf.d/*\n",
        )
        .unwrap();
        fs::write(ssh.join("conf.d/hosts"), "Host gpu\nInclude config\n").unwrap();
        let store = ConfigStore::new(dir.path().join("app"), home);
        let host = store
            .save(Host {
                id: "".into(),
                name: "App host".into(),
                target: "100.64.0.1".into(),
                username: None,
                port: Some(2222),
                identity_file: None,
                identity_id: None,
                proxy_jump: None,
                jump_hosts: vec![],
                proxy_command: None,
                proxy: None,
                environment: String::new(),
                workspace: Default::default(),
                runtime_config: None,
                tags: vec![],
                group: "Research".into(),
                source: "app".into(),
            })
            .unwrap();
        assert_eq!(store.inventory().unwrap().hosts.len(), 4);
        let identity = store
            .save_identity(Identity {
                id: String::new(),
                name: "Test identity".into(),
                username: "developer".into(),
                identity_file: None,
            })
            .unwrap();
        let mut configured = host.clone();
        configured.identity_id = Some(identity.id);
        configured.proxy_jump = Some("jump-alias".into());
        store.save(configured).unwrap();
        let resolved = store.host(&host.id).unwrap();
        assert_eq!(resolved.username.as_deref(), Some("developer"));
        assert!(crate::ssh::ssh_arguments(&resolved)
            .unwrap()
            .windows(2)
            .any(|v| v == ["-J", "jump-alias"]));
        store.set_tags(&host.id, vec!["lab".into()]).unwrap();
        assert_eq!(store.host(&host.id).unwrap().tags, vec!["lab"]);
        assert!(store
            .set_tags("system:lab", vec!["imported".into()])
            .is_err());
        let mut unsafe_host = host.clone();
        unsafe_host.proxy_jump = Some("jump;echo bad".into());
        assert!(validate_host(&unsafe_host).is_err());
        let mut edited = host.clone();
        edited.port = Some(2200);
        store.save(edited).unwrap();
        assert_eq!(store.host(&host.id).unwrap().port, Some(2200));
        assert!(store.remove("system:lab").is_err());
        store.remove(&host.id).unwrap();
        assert_eq!(store.inventory().unwrap().hosts.len(), 3);
        fs::write(store.path(), "bad-json").unwrap();
        assert!(store.save(host).is_err());
        assert_eq!(fs::read_to_string(store.path()).unwrap(), "bad-json");
    }
}
