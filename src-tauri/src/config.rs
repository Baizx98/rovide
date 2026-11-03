use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeSet,
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Host {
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
    pub tags: Vec<String>,
    pub group: String,
    pub source: String,
}

#[derive(Debug, Default, Serialize, Deserialize)]
pub struct HostDocument {
    pub version: u32,
    pub hosts: Vec<Host>,
}

pub struct ConfigStore {
    pub root: PathBuf,
    pub home: PathBuf,
    lock: Mutex<()>,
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
    Ok(())
}

impl ConfigStore {
    pub fn key_records(&self) -> Result<Vec<crate::ssh::PublicKey>, String> {
        self.read_json("key-references.json")
    }
    pub fn save_key_record(
        &self,
        mut key: crate::ssh::PublicKey,
    ) -> Result<crate::ssh::PublicKey, String> {
        let _guard = self.lock.lock().map_err(|e| e.to_string())?;
        let mut keys = self.key_records()?;
        if let Some(previous) = keys.iter().find(|k| k.private_path == key.private_path) {
            if !previous.id.is_empty() {
                key.id = previous.id.clone();
            }
        }
        keys.retain(|k| k.private_path != key.private_path);
        keys.push(key.clone());
        self.write_json("key-references.json", &keys)?;
        Ok(key)
    }
    fn read_json<T: serde::de::DeserializeOwned + Default>(&self, name: &str) -> Result<T, String> {
        let p = self.root.join(name);
        if !p.exists() {
            return Ok(T::default());
        }
        serde_json::from_slice(&fs::read(p).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
    }
    fn write_json<T: Serialize>(&self, name: &str, value: &T) -> Result<(), String> {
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
    pub fn identities(&self) -> Result<Vec<Identity>, String> {
        self.read_json("identities.json")
    }
    pub fn save_identity(&self, mut value: Identity) -> Result<Identity, String> {
        let _guard = self.lock.lock().map_err(|e| e.to_string())?;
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
        let mut values = self.identities()?;
        if value.id.is_empty() {
            value.id = uuid::Uuid::new_v4().to_string();
        }
        values.retain(|v| v.id != value.id);
        values.push(value.clone());
        self.write_json("identities.json", &values)?;
        Ok(value)
    }
    pub fn set_tags(&self, id: &str, tags: Vec<String>) -> Result<(), String> {
        let host = self.host(id)?;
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
            lock: Mutex::new(()),
        }
    }
    pub fn path(&self) -> PathBuf {
        self.root.join("connections.json")
    }
    pub fn key_dir(&self) -> PathBuf {
        self.root.join("ssh").join("keys")
    }

    fn read(&self) -> Result<Vec<Host>, String> {
        let path = self.path();
        if !path.exists() {
            return Ok(vec![]);
        }
        let doc: HostDocument =
            serde_json::from_slice(&fs::read(path).map_err(|e| format!("读取主机配置失败：{e}"))?)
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

    pub fn host(&self, id: &str) -> Result<Host, String> {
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

    pub fn save(&self, mut host: Host) -> Result<Host, String> {
        let _guard = self.lock.lock().map_err(|e| e.to_string())?;
        validate_host(&host)?;
        if host.source == "system" || host.id.starts_with("system:") {
            return Err("SSH Config 是只读来源，请在原文件中编辑".into());
        }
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
        Ok(s) => s,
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
                identity_file: Some("C:/keys/test".into()),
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
        store
            .set_tags("system:lab", vec!["imported".into()])
            .unwrap();
        assert_eq!(store.host("system:lab").unwrap().tags, vec!["imported"]);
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
