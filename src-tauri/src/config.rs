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
            group: "本机 SSH Config".into(),
            source: "system".into(),
        }));
        Ok(HostInventory {
            hosts,
            warnings,
            system_config_path: ssh_dir.join("config").display().to_string(),
            app_config_path: self.path().display().to_string(),
            key_directory: self.key_dir().display().to_string(),
        })
    }

    pub fn host(&self, id: &str) -> Result<Host, String> {
        self.inventory()?
            .hosts
            .into_iter()
            .find(|h| h.id == id)
            .ok_or_else(|| "主机不存在，请刷新列表".into())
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
                group: "Research".into(),
                source: "app".into(),
            })
            .unwrap();
        assert_eq!(store.inventory().unwrap().hosts.len(), 4);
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
